#!/usr/bin/env python3
"""IA LOTO V53 - independent, fail-closed experimental prospective pipeline.

No prediction is guaranteed, and GitHub commit timestamps are NOT RFC3161 attestations.
Requires Python >=3.11. No third-party dependencies.
"""
import argparse
import csv
from datetime import date, datetime, timedelta, timezone
from html import unescape
from html.parser import HTMLParser
import hashlib
import io
import json
import os
from pathlib import Path
import re
from secrets import SystemRandom
import sys
import tempfile
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen
import zipfile
from zoneinfo import ZoneInfo

PARIS = ZoneInfo('Europe/Paris')
BASE = Path(__file__).resolve().parent
if BASE.name == 'automation':
    BASE = BASE.parent
STATE = BASE / 'automatisation' / 'etat.json'
DATA_DIR = BASE / 'automatisation' / 'donnees'
JOURNAL = BASE / 'automatisation' / 'journal'
PUBLIC = BASE / 'automatisation' / 'tableau.json'
CONFIG = {
    'loto': {'page': 'https://www.fdj.fr/jeux-de-tirage/loto/historique', 'weekdays': {0, 2, 5}, 'limit': 49, 'extra': 10},
    'euromillions': {'page': 'https://www.fdj.fr/jeux-de-tirage/euromillions-my-million/historique', 'weekdays': {1, 4}, 'limit': 50, 'extra': 12},
}
HEADERS = {'User-Agent': 'IA-LOTO-V53-archives-scientifiques/1.0 (+GitHub Actions; no gameplay)'}


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')


def canonical(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


def digest(obj):
    return hashlib.sha256(canonical(obj)).hexdigest()


def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    data = json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2) + '\n'
    # Atomic replacement prevents a truncated published JSON on interruption.
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent,
                                     prefix='.' + path.name + '.', delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            temp.unlink(missing_ok=True)
            raise
    os.replace(temp, path)


def get(url):
    u = urlparse(url)
    if u.scheme != 'https' or u.hostname not in {'www.fdj.fr', 'www.sto.api.fdj.fr', 'sto.api.fdj.fr'}:
        raise ValueError('Domaine FDJ non autorisé: ' + str(u.hostname))
    with urlopen(Request(url, headers=HEADERS), timeout=30) as response:
        final = urlparse(response.geturl())
        if final.scheme != 'https' or final.hostname not in {'www.fdj.fr', 'www.sto.api.fdj.fr', 'sto.api.fdj.fr'}:
            raise ValueError('Redirection vers un site non officiel')
        result = response.read(8_000_001)
        if len(result) > 8_000_000:
            raise ValueError('Archive trop volumineuse')
        return result


class ArchiveLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.current = None
        self.depth = 0
    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.current = {'href': dict(attrs).get('href', ''), 'title': ''}
    def handle_data(self, data):
        if self.current is not None:
            self.current['title'] += data
    def handle_endtag(self, tag):
        if tag == 'a' and self.current is not None:
            self.links.append(self.current)
            self.current = None


def official_zip_urls(page):
    """Archive links in publication order; stop before the other LOTO game sections.

    The published FDJ page may keep archives in distinct date ranges. Never
    assume the first archive contains the current year.
    """
    html = get(page).decode('utf-8', errors='replace')
    # On LOTO, Grand/Super/Christmas archives must NOT be counted as regular LOTO.
    if '/loto/' in page:
        boundary = re.search(r'Historique\s+(?:Grand\s+Loto|Super\s+Loto)', html, re.I)
        if boundary:
            html = html[:boundary.start()]
    parser = ArchiveLinks()
    parser.feed(html)
    result = []
    for item in parser.links:
        url = urljoin(page, item['href'])
        u = urlparse(url)
        if (u.scheme == 'https' and u.hostname in ('www.sto.api.fdj.fr', 'sto.api.fdj.fr')
                and ('/documentations/' in u.path or u.path.lower().endswith('.zip'))):
            result.append(url)
    return list(dict.fromkeys(result))


def normalize_date(s):
    s = str(s).strip()
    for fmt in ('%d/%m/%Y', '%Y-%m-%d', '%d-%m-%Y'):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError('Date invalide ' + s)


# FDJ rank order, excluding the jackpot. Rank 9 of LOTO pays both 1+Chance and 0+Chance.
PAYOUT_RANKS = {
    'loto': [(5, 0), (4, 1), (4, 0), (3, 1), (3, 0), (2, 1), (2, 0), (1, 1), (0, 1)],
    'euromillions': [(5, 1), (5, 0), (4, 2), (4, 1), (3, 2), (4, 0),
                     (2, 2), (3, 1), (3, 0), (1, 2), (2, 1), (2, 0)],
}


def payout_rates(raw, mapping, game):
    suffix = '' if game == 'loto' else '_euro_millions'
    rates = []
    for rank, (main, extra) in enumerate(PAYOUT_RANKS[game], start=2):
        rank = min(rank, 9) if game == 'loto' else rank
        column = mapping.get(f'rapport_du_rang{rank}{suffix}')
        amount = (raw.get(column) or '').strip()
        if not re.fullmatch(r'[0-9]{1,8}(?:[.,][0-9]{1,2})?', amount):
            return None
        rates.append(f'{main} {extra} {amount.replace(".", ",")}')
    return '\n'.join(rates)



def star_payout_rates(raw, mapping):
    pairs = [(5, 1), (4, 2), (4, 1), (3, 2), (2, 2), (3, 1), (1, 2), (0, 2), (2, 1), (0, 1)]
    rates = []
    for rank, (main, extra) in enumerate(pairs, start=1):
        amount = (raw.get(mapping.get(f'rapport_du_rang{rank}_etoile')) or '').strip()
        if not re.fullmatch(r'[0-9]{1,8}(?:[.,][0-9]{1,2})?', amount):
            return None
        rates.append(f'{main} {extra} {amount.replace(".", ",")}')
    return '\n'.join(rates)


def payout_cents(amount):
    match = re.fullmatch(r'([0-9]{1,8})(?:[.,]([0-9]{1,2}))?', (amount or '').strip())
    if not match:
        return None
    euros, cents = match.groups()
    return int(euros) * 100 + int((cents or '').ljust(2, '0'))


def loto_draw_payouts(raw, mapping):
    main = payout_rates(raw, mapping, 'loto')
    if not main:
        return {}
    rates = {}
    for line in main.splitlines():
        count, chance, amount = line.split()
        rates[f'{count}:{chance}'] = payout_cents(amount)
    jackpot = payout_cents(raw.get(mapping.get('rapport_du_rang1')))
    winners = (raw.get(mapping.get('nombre_de_gagnant_au_rang1')) or '').strip()
    if jackpot and winners.isdigit() and int(winners) > 0:
        rates['5:1'] = jackpot
    return {'payouts': rates}


def second_draw_payouts(raw, mapping):
    amounts = {}
    for rank in range(1, 5):
        column = mapping.get(f'rapport_du_rang{rank}_second_tirage')
        amount = payout_cents(raw.get(column))
        if amount is None:
            return {}
        amounts[str(6 - rank)] = amount
    return {'payouts': amounts}


def merge_draw_rows(old, current):
    if old is None:
        return current
    for key in old.keys() & current.keys():
        if old[key] != current[key]:
            raise ValueError('Contradiction entre tirages FDJ : ' + current['date'])
    return {**old, **current}


def parse_csv(content, game, *, payouts=None):
    decoded = None
    for enc in ('utf-8-sig', 'cp1252', 'latin-1'):
        try:
            decoded = content.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if decoded is None:
        raise ValueError('Encodage CSV inconnu')
    if not decoded.strip():
        raise ValueError('CSV vide')
    first = decoded.splitlines()[0]
    sep = ';' if first.count(';') >= first.count(',') else ','
    records = csv.DictReader(io.StringIO(decoded), delimiter=sep)
    if not records.fieldnames:
        raise ValueError('CSV sans entête')
    import unicodedata
    def norm(x):
        x = unicodedata.normalize('NFKD', x or '').encode('ascii', 'ignore').decode().strip().lower()
        return re.sub(r'[^a-z0-9_]', '', x)
    mapping = {norm(c): c for c in records.fieldnames if c is not None}
    def pick(*names):
        for n in names:
            if n in mapping:
                return mapping[n]
        raise ValueError('Colonne FDJ manquante: ' + '/'.join(names))
    second = game == 'loto-second-tirage'
    config = CONFIG['loto' if second else game]
    dkey = pick('date_de_tirage', 'date_tirage', 'date')
    if second:
        fields = [f'boule_{i}_second_tirage' for i in range(1, 6)]
        if not any(field in mapping for field in fields):
            return []
        keys = [pick(field) for field in fields]
        extra_keys = []
    else:
        keys = [pick(f'boule_{i}', f'n{i}', f'numero_{i}') for i in range(1, 6)]
        extra_keys = ([pick('numero_chance', 'chance', 'b1')] if game == 'loto' else
                      [pick(f'etoile_{i}', f'e{i}') for i in (1, 2)])
    results = []
    seen = {}
    for raw in records:
        if not raw.get(dkey):
            continue
        dt = normalize_date(raw[dkey])
        # Ordinary LOTO only; archives for Super LOTO are separate.
        if dt < ('2019-11-06' if second else '2008-10-06' if game == 'loto' else '2016-09-27'):
            continue
        if second and not any(str(raw.get(k) or '').strip() for k in keys):
            continue
        try:
            nums = [int(raw[k]) for k in keys]
            extras = [int(raw[k]) for k in extra_keys]
        except (TypeError, ValueError, KeyError) as exc:
            raise ValueError('Numéros invalides ou incomplets pour '+dt) from exc
        if len(set(nums)) != 5 or not all(1 <= n <= config['limit'] for n in nums):
            raise ValueError('Numéros invalides pour ' + dt)
        if len(set(extras)) != len(extras) or not all(1 <= x <= config['extra'] for x in extras):
            raise ValueError('Extra invalides pour ' + dt)
        if date.fromisoformat(dt).weekday() not in config['weekdays']:
            raise ValueError('Jour inattendu pour ' + dt)
        entry = {'date': dt, 'nums': sorted(nums)}
        if not second:
            entry['extras'] = sorted(extras)
        if second or game == 'loto':
            if second:
                entry.update(second_draw_payouts(raw, mapping))
            elif dt >= '2019-11-06':
                entry.update(loto_draw_payouts(raw, mapping))
            seen[dt] = merge_draw_rows(seen.get(dt), entry)
        else:
            if dt in seen and seen[dt] != entry:
                raise ValueError('Tirages contradictoires dans le CSV : '+dt)
            if dt not in seen:
                results.append(entry)
            seen[dt] = entry
        if payouts is not None and not second:
            main = payout_rates(raw, mapping, game)
            rates = {'rates': main} if main else None
            if rates and game == 'euromillions':
                star = star_payout_rates(raw, mapping)
                if star:
                    rates['starRates'] = star
            if rates and (dt not in payouts or payouts[dt] == rates):
                payouts[dt] = rates
            elif rates:
                payouts[dt] = None
    return list(seen.values()) if second or game == 'loto' else results


def fetch_history(game, as_of=None, now=None, *, require_forecast_window=True, payout_reference=None, payout_reports=None):
    """Collect official archive links, without assuming link ordering.

    Only archives that can be parsed under the current game's rules are used.
    We examine overlapping archives before accepting coverage and explicitly
    reject conflicting draw rows. Never infer a missing result from an archive.
    """
    calendar = 'loto' if game == 'loto-second-tirage' else game
    urls = official_zip_urls(CONFIG[calendar]['page'])
    if not urls:
        raise ValueError('Aucune URL ZIP officielle détectée pour ' + game)
    if len(urls) > 10:
        raise ValueError('Liste FDJ inattendue : trop de liens ZIP')
    rows, archives, rejected = {}, [], []
    references = {}
    today = as_of or (now or datetime.now(PARIS)).astimezone(PARIS).date()
    if isinstance(today, datetime):
        now = today
        today = now.astimezone(PARIS).date()
    cutoff = now or datetime.combine(today, datetime.min.time(), PARIS)
    target = next_draw(calendar, today, cutoff)
    for url in urls:
        try:
            payload = get(url)
        except (OSError, ValueError) as exc:
            rejected.append({'url': url, 'reason': str(exc)[:160]})
            continue
        if not zipfile.is_zipfile(io.BytesIO(payload)):
            rejected.append({'url': url, 'reason': 'réponse non ZIP'})
            continue
        parsed = []
        payouts = {} if payout_reference is not None else None
        try:
            with zipfile.ZipFile(io.BytesIO(payload)) as z:
                names = [i for i in z.infolist() if i.filename.lower().endswith('.csv') and not i.is_dir()]
                if not names:
                    raise ValueError('ZIP sans CSV')
                for inf in names:
                    if inf.file_size < 0 or inf.file_size > 15_000_000 or inf.compress_size > 8_000_000:
                        raise ValueError('CSV trop volumineux')
                    if '..' in Path(inf.filename).parts or inf.filename.startswith('/'):
                        raise ValueError('Chemin ZIP interdit')
                    parsed.extend(parse_csv(z.read(inf), game, payouts=payouts))
        except (ValueError, zipfile.BadZipFile, RuntimeError) as exc:
            rejected.append({'url':url, 'reason':str(exc)[:160]})
            continue
        parsed = [row for row in parsed if result_available(row['date'], today, now)]
        if not parsed:
            continue
        for item in parsed:
            old = rows.get(item['date'])
            if game in ('loto', 'loto-second-tirage'):
                rows[item['date']] = merge_draw_rows(old, item)
            else:
                if old is not None and old != item:
                    raise ValueError('Dates FDJ contradictoires : ' + item['date'])
                rows[item['date']] = item
            if payouts is not None and item['date'] in payouts:
                dt = item['date']
                rate = payouts[dt]
                if not rate or (dt in references and (not references[dt] or any(references[dt].get(key) != value for key, value in rate.items()))):
                    references[dt] = None
                else:
                    references[dt] = {'date': dt, 'url': url, **rate}
        archives.append({'url':url, 'zip_sha256':hashlib.sha256(payload).hexdigest(),
                         'parsed_rows':len(parsed)})
    data = sorted(rows.values(), key=lambda r:r['date'])
    if not data:
        raise ValueError('Aucun historique utilisable : ' + str(rejected[:3]))
    # A final, explicit coverage proof is necessary even when the source has
    # enough rows in total but lacks the most recent drawing(s).
    try:
        if require_forecast_window and game == calendar:
            build_forecast(game, data, target)
    except ValueError as exc:
        raise ValueError('Archives FDJ insuffisantes ou périmées : ' + str(exc) +
                         '; archives rejetées : ' + str(rejected[:3])) from exc
    if payout_reference is not None and references.get(data[-1]['date']):
        payout_reference.update(references[data[-1]['date']])
    if payout_reports is not None:
        payout_reports.update({day: row for day, row in references.items() if row})
    return data, archives


def result_available(draw_date, today, now):
    key = today.isoformat()
    return draw_date < key or (draw_date == key and
                               (now is None or now.astimezone(PARIS).hour >= 21))


def save_history(game, data, sources):
    path = DATA_DIR / (game + '.json')
    rows = {}
    previous_sources = []
    if path.exists():
        previous = json.loads(path.read_text(encoding='utf-8'))
        rows = {row['date']: row for row in previous['draws']}
        previous_sources = previous['source']
    for row in data:
        old = rows.get(row['date'])
        if game in ('loto', 'loto-second-tirage'):
            rows[row['date']] = merge_draw_rows(old, row)
        else:
            if old is not None and old != row:
                raise ValueError('Contradiction avec l’historique conservé : ' + row['date'])
            rows[row['date']] = row
    by_archive = {(src['url'], src.get('zip_sha256') or src.get('html_sha256')): src
                  for src in previous_sources + sources}
    write_json(path, {'source': list(by_archive.values()), 'retrieved_at': stamp(),
                      'draws': sorted(rows.values(), key=lambda row: row['date'])})


def jackpot_offer(game, html, now):
    """Read the dated public announcement, independently of historical jackpot amounts."""
    title = re.search(r'<title>([^<]+)</title>', html, re.IGNORECASE)
    text = ' '.join(unescape(title.group(1)).casefold().split()) if title else ''
    game_name = 'loto' if game == 'loto' else 'euromillions'
    if not text.startswith(game_name):
        raise ValueError('Annonce du jeu absente')
    months = ('janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
              'septembre', 'octobre', 'novembre', 'décembre')
    weekdays = ('lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche')
    match = re.search(r'([0-9]{1,3}(?:[.,][0-9]{1,2})?) *m€ (?:ce )?([a-z]+) ([0-9]{1,2})'
                      r'(?:er)? ([a-zéû]+)(\.)?(?: (20[0-9]{2}))?(?=[ !.]|$)', text)
    if not match:
        raise ValueError('Montant ou date de l’annonce illisible')
    value, weekday, day, month, abbreviated, year = match.groups()
    day = int(day)
    for offset in range(8):
        candidate = now.date() + timedelta(days=offset)
        month_name = months[candidate.month - 1]
        if (candidate.day == day and weekdays[candidate.weekday()] == weekday
                and (month_name.startswith(month) if abbreviated else month_name == month)
                and (not year or candidate.year == int(year))
                and candidate.weekday() in CONFIG[game]['weekdays']):
            amount = int(round(float(value.replace(',', '.')) * 1_000_000))
            if 0 < amount <= 1_000_000_000:
                return {'date': candidate.isoformat(), 'amount': amount}
    raise ValueError('L’annonce ne correspond pas à un prochain tirage ordinaire')


def collect_jackpots(now):
    offers = {}
    for game, config in CONFIG.items():
        page = config['page'].removesuffix('/historique')
        try:
            offer = jackpot_offer(game, get(page).decode('utf-8'), now)
            offers[game] = {**offer, 'source': page}
        except (OSError, ValueError, RuntimeError) as error:
            print(f'Jackpot {game} indisponible : {error}', file=sys.stderr)
    return offers


def latest_euromillions_result(payload, expected, now):
    """Read the exact dated result from the official page's serialized draw data."""
    page = payload.decode('utf-8').replace(r'\"', '"')
    results = []
    decoder = json.JSONDecoder()
    for match in re.finditer(r'\{"id":"[^"]+","gameName":"euromillions","date":"'
                             + re.escape(expected) + r'T', page):
        try:
            draw, _ = decoder.raw_decode(page, match.start())
            published = datetime.fromisoformat(draw['date'])
            if published.tzinfo is None or published > now or published.astimezone(PARIS).date().isoformat() != expected:
                continue
            if published.astimezone(PARIS).weekday() not in CONFIG['euromillions']['weekdays']:
                continue
            if draw.get('gameExternalId') != 'draw-20' or not draw.get('shares'):
                continue
            numbers = sorted(int(n) for n in draw['numbers'])
            stars = sorted(int(n) for n in draw['complementariesNumbers'])
            if len(numbers) != 5 or len(set(numbers)) != 5 or not all(1 <= n <= 50 for n in numbers):
                continue
            if len(stars) != 2 or len(set(stars)) != 2 or not all(1 <= n <= 12 for n in stars):
                continue
        except (ValueError, KeyError, TypeError):
            continue
        results.append({'date': expected, 'nums': numbers, 'extras': stars})
    if not results:
        raise ValueError('Tirage attendu absent de la page officielle EuroMillions')
    if any(row != results[0] for row in results):
        raise ValueError('Tirages contradictoires sur la page officielle EuroMillions')
    return results[0]


EUROMILLIONS_RESULTS_PAGE = 'https://www.fdj.fr/jeux-de-tirage/euromillions-my-million/resultats'


def fetch_recent_euromillions(expected, now):
    payload = get(EUROMILLIONS_RESULTS_PAGE)
    result = latest_euromillions_result(payload, expected, now)
    source = {'url': EUROMILLIONS_RESULTS_PAGE, 'html_sha256': hashlib.sha256(payload).hexdigest(),
              'draw_date': expected, 'parsed_rows': 1}
    return result, source


LOTO_RESULTS_PAGE = 'https://www.fdj.fr/jeux-de-tirage/loto/resultats'


def loto_live_payouts(shares, second=False):
    ranks = ['5', '4', '3', '2'] if second else [
        '5:1', '5:0', '4:1', '4:0', '3:1', '3:0', '2:1', '2:0', '0/1:1']
    amounts = {}
    if not isinstance(shares, list):
        return {}
    for entry in shares:
        if not isinstance(entry, dict):
            return {}
        rank = entry.get('divisionId')
        if type(rank) is not int or rank < 1:
            return {}
        if rank > len(ranks):
            continue
        key = ranks[rank - 1]
        ball_count = entry.get('number')
        position = ball_count if second else f"{ball_count}:{entry.get('chance', '0')}"
        if position != key or entry.get('winsetId') != int(second) or key in amounts:
            return {}
        amount = payout_cents(str(entry.get('amount', '')))
        if amount is None:
            return {}
        amounts[key] = amount
    if len(amounts) != len(ranks):
        return {}
    if not second:
        amounts['0:1'] = amounts['1:1'] = amounts.pop('0/1:1')
        jackpot = next(entry for entry in shares if entry['divisionId'] == 1)
        if type(jackpot.get('winners')) is not int or jackpot['winners'] <= 0:
            amounts.pop('5:1')
    return {'payouts': amounts}


def latest_loto_results(payload, expected, now):
    page = payload.decode('utf-8').replace(r'\"', '"')
    decoder = json.JSONDecoder()
    results = {}
    for match in re.finditer(r'\{"id":"[^"]+","gameName":"loto","date":"'
                             + re.escape(expected) + r'T', page):
        try:
            draw, _ = decoder.raw_decode(page, match.start())
            published = datetime.fromisoformat(draw['date'])
            day = published.astimezone(PARIS)
            if (published.tzinfo is None or published > now or day.date().isoformat() != expected
                    or day.weekday() not in CONFIG['loto']['weekdays']
                    or draw.get('gameExternalId') != 'draw-13' or draw.get('lotoType') != 'loto'):
                continue
            numbers = sorted(int(n) for n in draw['numbers'])
            extras = [int(n) for n in draw['complementariesNumbers']]
            if len(set(numbers)) != 5 or len(numbers) != 5 or not all(1 <= n <= 49 for n in numbers):
                continue
            if len(extras) != 1 or not 1 <= extras[0] <= 10:
                continue
        except (ValueError, KeyError, TypeError):
            continue
        shares = draw.get('shares')
        if not isinstance(shares, list):
            shares = []
        main = {'date': expected, 'nums': numbers, 'extras': extras,
                **loto_live_payouts(shares[0] if shares else None)}
        results['loto'] = merge_draw_rows(results.get('loto'), main)
        options = draw.get('options')
        try:
            second = sorted(int(n) for n in options.get('numbers', [])) if isinstance(options, dict) else []
        except (ValueError, TypeError):
            continue
        if len(set(second)) == len(second) == 5 and all(1 <= n <= 49 for n in second):
            row = {'date': expected, 'nums': second,
                   **loto_live_payouts(shares[1] if len(shares) > 1 else None, second=True)}
            results['loto-second-tirage'] = merge_draw_rows(results.get('loto-second-tirage'), row)
    return results


def collect_live_loto(now=None):
    now = (now or datetime.now(PARIS)).astimezone(PARIS)
    if now.weekday() not in CONFIG['loto']['weekdays'] or (now.hour, now.minute) < (20, 45):
        return {'status': 'outside_window'}
    expected = now.date().isoformat()
    payload = get(LOTO_RESULTS_PAGE)
    results = latest_loto_results(payload, expected, now)
    source = {'url': LOTO_RESULTS_PAGE, 'html_sha256': hashlib.sha256(payload).hexdigest(),
              'draw_date': expected, 'parsed_rows': 1}
    updates = {}
    for game, row in results.items():
        path = DATA_DIR / (game + '.json')
        previous = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'draws': []}
        old = next((item for item in previous['draws'] if item['date'] == expected), None)
        merged = merge_draw_rows(old, row)
        if merged != old:
            updates[game] = merged
    for game, row in updates.items():
        save_history(game, [row], [source])
    return {'date': expected, 'published': list(updates),
            'reports': {game: 'payouts' in row for game, row in results.items()}}


def collect_results(now=None, include_jackpots=False, include_recent_results=False):
    """Refresh official histories even if prospective certification is unavailable."""
    now = (now or datetime.now(PARIS)).astimezone(PARIS)
    latest_day = now.date() - timedelta(days=int(now.hour < 21))
    report = {'checked_at_utc': stamp(), 'games': {}}
    payout_path = DATA_DIR / 'baremes.json'
    known_payouts = json.loads(payout_path.read_text(encoding='utf-8')) if payout_path.exists() else {}
    new_payouts = dict(known_payouts)
    for game in (*CONFIG, 'loto-second-tirage'):
        calendar = 'loto' if game == 'loto-second-tirage' else game
        expected = expected_dates(calendar, latest_day - timedelta(days=7), latest_day)[-1]
        try:
            reference, reports = {}, {}
            rows, sources = fetch_history(game, as_of=now.date(), now=now, require_forecast_window=False,
                                          payout_reference=None if game == 'loto-second-tirage' else reference,
                                          payout_reports=reports if game == 'euromillions' else None)
            rows = [row for row in rows if result_available(row['date'], now.date(), now)]
            if include_recent_results and game == 'euromillions' and not any(row['date'] == expected for row in rows):
                try:
                    recent, source = fetch_recent_euromillions(expected, now)
                    rows.append(recent)
                    rows.sort(key=lambda row: row['date'])
                    sources.append(source)
                except (OSError, ValueError, RuntimeError) as error:
                    print(f'Résultat EuroMillions récent indisponible : {error}', file=sys.stderr)
            if not rows:
                raise ValueError('Aucun résultat FDJ disponible.')
            save_history(game, rows, sources)
            if reference and reference['date'] > known_payouts.get(game, {}).get('date', ''):
                new_payouts[game] = reference
            if reports:
                stored = {row['date']: row for row in known_payouts.get('euromillionsReports', [])}
                for day, row in reports.items():
                    if day not in stored or 'starRates' in row:
                        stored[day] = row
                new_payouts['euromillionsReports'] = [stored[day] for day in sorted(stored)[-120:]]
            last = rows[-1]['date']
            state = {'latest_verified': last,
                     'status': 'current' if last >= expected else 'waiting'}
        except (OSError, ValueError, RuntimeError) as error:
            state = {'status': 'unavailable', 'reason': str(error)}
        report['games'][game] = {'expected': expected, **state}
    if new_payouts != known_payouts:
        write_json(payout_path, new_payouts)
    if include_jackpots:
        report['jackpots'] = collect_jackpots(now)
        report['jackpots_checked_at_utc'] = stamp()
    write_json(DATA_DIR.parent / 'collecte.json', report)
    return report


def next_draw(game, today, now=None):
    # Never propose a new forecast for an already closed draw day.
    local = (now or datetime.now(PARIS)).astimezone(PARIS)
    for i in range(9):
        d = today + timedelta(days=i)
        if d.weekday() not in CONFIG[game]['weekdays']:
            continue
        if d == local.date() and local.hour >= 18:
            continue
        return d
    raise ValueError('Date du prochain tirage introuvable')


def expected_dates(game, first, last):
    days = []
    d = first
    while d <= last:
        if d.weekday() in CONFIG[game]['weekdays']:
            days.append(d.isoformat())
        d += timedelta(days=1)
    return days


def build_forecast(game, data, target):
    key = target.isoformat()
    before = [r for r in data if r['date'] < key]
    if target.weekday() not in CONFIG[game]['weekdays']:
        raise ValueError('Jour cible invalide')
    if game == 'loto':
        if len(before) < 300:
            raise ValueError('Moins de 300 tirages disponibles')
        sample = before[-300:]
        # Catch missing calendar events; fail closed for Super LOTO replacements.
        expect = expected_dates(game, date.fromisoformat(sample[0]['date']), target - timedelta(days=1))
        if [r['date'] for r in sample] != expect:
            raise ValueError('Historique LOTO incomplet (ou tirage exceptionnel): fenêtre non validée')
    else:
        start = target - timedelta(days=365)
        sample = [r for r in before if r['date'] >= start.isoformat()]
        expect = expected_dates(game, start, target - timedelta(days=1))
        if [r['date'] for r in sample] != expect:
            raise ValueError('Historique EuroMillions incomplet sur 365 jours')
    main = [0] * (CONFIG[game]['limit'] + 1)
    extra = [0] * (CONFIG[game]['extra'] + 1)
    for row in sample:
        for n in row['nums']:
            main[n] += 1
        for n in row['extras']:
            extra[n] += 1
    hot = sorted(range(1, len(main)), key=lambda n: (-main[n], n))
    hot_extra = sorted(range(1, len(extra)), key=lambda n: (-extra[n], n))
    if game == 'loto':
        def trend(field, limit, count):
            recent = [0] * (limit + 1)
            reference = [0] * (limit + 1)
            for index, row in enumerate(sample[-100:]):
                for number in row[field]:
                    reference[number] += 1
                    if index >= 70:
                        recent[number] += 1
            ranked = sorted(range(1, limit + 1),
                            key=lambda n: (-(recent[n] / 30 - reference[n] / 100), n))
            return sorted(ranked[:count])

        grids = [{'method': 'TENDANCES_30_100_FIGE_V1',
                  'numbers': trend('nums', 49, 5), 'extras': trend('extras', 10, 1)}]
    else:
        grids = [{'method': 'CHAUDS365_TOP15_RANGS_'+str(i*5+1)+'_'+str((i+1)*5),
                  'numbers': sorted(hot[5*i:5*i+5]), 'extras': sorted(hot_extra[2*i:2*i+2])} for i in range(3)]
    return {'game': game, 'target': key, 'sample_start': sample[0]['date'], 'sample_end': sample[-1]['date'],
            'count': len(sample), 'method_version': 2 if game == 'loto' else 1, 'grids': grids,
            **({'uniform_reference': {'expected_number_hits_per_draw': 25/49,
                                      'expected_extra_hits_per_draw': 1/10}}
               if game == 'loto' else {}),
            'main_frequency': {str(i): main[i] for i in range(1, len(main))},
            'extra_frequency': {str(i): extra[i] for i in range(1, len(extra))},
            'advantage_proven': False}


def evaluate(prediction, result):
    return [{'method': g['method'], 'number_hits': len(set(g['numbers']) & set(result['nums'])),
             'extra_hits': len(set(g['extras']) & set(result['extras']))} for g in prediction['grids']]


def validate_prior_forecast(file, target=None):
    """Do not evaluate a modified or uncertified forecast as prospective."""
    entry = json.loads(file.read_text('utf-8'))
    forecast = entry.get('forecast')
    if not isinstance(forecast, dict) or entry.get('content_sha256') != digest(forecast):
        raise ValueError('Prévision modifiée / empreinte incorrecte : ' + file.name)
    if target is not None and forecast.get('target') != target:
        raise ValueError('Nom de prévision et date contradictoires : ' + file.name)
    return entry


def is_verified_prospectively(file):
    """Independent cryptographic recheck, not a boolean from a JSON manifest."""
    from timestamp import check_existing, PROOFS, PARIS as PROOF_PARIS
    entry = validate_prior_forecast(file)
    target = entry['forecast']['target']
    deadline = datetime.fromisoformat(target + 'T18:00:00').replace(tzinfo=PROOF_PARIS)
    dest = PROOFS / file.stem
    manifest = dest.with_suffix('.json')
    if not manifest.is_file():
        return False
    check_existing(file, dest, manifest, deadline)
    return True


def run(today=None, now=None, histories=None):
    now = now or datetime.now(PARIS)
    if now.tzinfo is None:
        raise ValueError('Horodatage sans fuseau horaire')
    today = today or now.astimezone(PARIS).date()
    info = {'updated_utc': stamp(), 'mode': 'scientific_experiment_not_gameplay', 'games': {}, 'not_guaranteed': True}
    success = 0
    for game in CONFIG:
        try:
            if histories is None:
                data, sources = fetch_history(game, as_of=today, now=now)
            else:
                data = histories[game]
                sources = [{'url': 'fixture://test', 'zip_sha256': 'fixture'}]
            data = [row for row in data if result_available(row['date'], today, now)]
            save_history(game, data, sources)
            results_by_date = {row['date']: row for row in data}
            # Evaluation of all forecasts whose results are present, never overwriting old predictions.
            evaluations = []
            for file in sorted(JOURNAL.glob(game + '-*.json')):
                target_from_name = file.name[len(game)+1:-5]
                entry = validate_prior_forecast(file, target_from_name)
                if entry['forecast'].get('game') != game:
                    raise ValueError('Jeu de la prévision contradictoire : ' + file.name)
                hit = results_by_date.get(target_from_name)
                if hit:
                    # Ignore premature rows and refuse to call uncertified predictions
                    # a prospective success. RFC3161 tokens are checked every time.
                    close = datetime.fromisoformat(hit['date']+'T21:00:00').replace(tzinfo=PARIS)
                    if now.astimezone(PARIS) < close:
                        continue
                    try:
                        proof_verified = is_verified_prospectively(file)
                    except Exception as exc:
                        raise ValueError('Preuve cryptographique invalide pour '+file.name+': '+str(exc)) from exc
                    if not proof_verified:
                        evaluations.append({'forecast':file.name,'status':'uncertified_no_result_published'})
                        continue
                    outcome = {'target': hit['date'], 'actual': hit,
                               'comparisons': evaluate(entry['forecast'], hit),
                               'source_archive_sha256s': [src['zip_sha256'] for src in sources],
                               'forecast_sha256': hashlib.sha256(file.read_bytes()).hexdigest(),
                               'prospectively_certified': True}
                    out = JOURNAL / ('resultat-' + game + '-' + hit['date'] + '.json')
                    if out.exists():
                        previous = json.loads(out.read_text('utf-8'))
                        if any(previous.get(k) != outcome[k] for k in
                               ('target','actual','comparisons','forecast_sha256','prospectively_certified')):
                            raise ValueError('Résultat publié contradictoire : '+out.name)
                    else:
                        write_json(out, outcome)
                    evaluations.append({'file':out.name,'status':'certified_prospective_result',
                                        'comparisons': outcome['comparisons']})
            target = next_draw(game, today, now)
            out = JOURNAL / f'{game}-{target.isoformat()}.json'
            # During the draw day, publishing new prediction is blocked after 18:00 Paris.
            deadline = datetime(target.year, target.month, target.day, 18, 0, tzinfo=PARIS)
            if out.exists():
                validate_prior_forecast(out, target.isoformat())
                info['games'][game] = {'status': 'already_recorded', 'target': target.isoformat(), 'file': out.name, 'evaluated': evaluations}
            elif now.astimezone(PARIS) >= deadline:
                raise ValueError('Heure limite du tirage dépassée : aucune prévision rétrospective')
            else:
                forecast = build_forecast(game, data, target)
                if game == 'loto':
                    rng = SystemRandom()
                    forecast['grids'].append({'method': 'TEMOIN_UNIFORME_V1',
                                              'numbers': sorted(rng.sample(range(1, 50), 5)),
                                              'extras': [rng.randrange(1, 11)]})
                obj = {'forecast': forecast, 'created_utc': stamp(), 'sources': sources,
                       'content_sha256': digest(forecast), 'timestamp_proof': 'github_commit_only_NOT_RFC3161',
                       'official_archive_link': CONFIG[game]['page'], 'prospective_certified': False}
                write_json(out, obj)
                info['games'][game] = {'status': 'forecast_recorded', 'target': target.isoformat(), 'file': out.name,
                                       'sha256': obj['content_sha256'], 'evaluated': evaluations}
            success += 1
        except Exception as exc:
            info['games'][game] = {'status': 'blocked', 'reason': str(exc), 'prediction_created': False}
    # Don't represent an unsuccessful fetch as success.
    info['status'] = 'completed' if success == len(CONFIG) else 'partial_or_blocked'
    write_json(PUBLIC, info)
    write_json(STATE, {'last_run': info['updated_utc'], 'status': info['status']})
    return info


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--date', help='date de simulation (YYYY-MM-DD), test local seulement')
    ap.add_argument('--check', action='store_true', help='Code retour non-zéro en cas de blocage')
    ap.add_argument('--results-only', action='store_true', help='Actualiser uniquement les résultats FDJ')
    ap.add_argument('--loto-live-only', action='store_true', help='Actualiser le LOTO depuis la page de résultats FDJ')
    args = ap.parse_args()
    if args.date and os.getenv('GITHUB_ACTIONS'):
        raise SystemExit('Interdit de simuler une date dans GitHub Actions')
    today = date.fromisoformat(args.date) if args.date else None
    if args.loto_live_only:
        if args.date:
            ap.error('--loto-live-only utilise la date réelle')
        print(json.dumps(collect_live_loto(), ensure_ascii=False))
        return
    if args.results_only:
        if args.date:
            ap.error('--results-only utilise la date réelle')
        print(json.dumps(collect_results(include_jackpots=True, include_recent_results=True), ensure_ascii=False, indent=2))
        return
    info = run(today=today)
    print(json.dumps(info, ensure_ascii=False, indent=2))
    if args.check and info['status'] != 'completed':
        sys.exit(1)


if __name__ == '__main__':
    main()
