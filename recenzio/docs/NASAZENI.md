# Nasazení Plausio

Aplikace je jeden Node.js proces (Node ≥ 22.13) s databází SQLite v jednom souboru. Nemá žádné závislosti ke stažení. Potřebuje:
- **trvalý disk** pro databázi (`DB_FILE`),
- **jeden běžící proces** (scheduler odesílá zprávy na pozadí; proto žádné „uspávání“ stroje a jen jedna instance, SQLite nesdílejte mezi stroji),
- **HTTPS** před aplikací (reverzní proxy / platforma) a `TRUST_PROXY=1`.

## Proměnné prostředí
| Proměnná | Význam |
|---|---|
| `BASE_URL` | veřejná adresa s `https://` (do odkazů v SMS a e-mailech) |
| `DB_FILE` | cesta k databázi na trvalém disku (v Dockeru `/data/plausio.db`) |
| `HASH_SALT` | dlouhý náhodný řetězec (≥16 znaků), **po prvním nasazení neměnit** (jinak se rozbije seznam odhlášených) |
| `TRUST_PROXY` | `1` za proxy: IP klienta se bere z poslední hodnoty `X-Forwarded-For` (limity požadavků) |
| `PROVIDER_MODE` | `dry-run` (nic neodesílá) nebo `live` |
| `TWILIO_*`, `RESEND_API_KEY`, `MAIL_FROM` | poskytovatelé pro `live` |
| `GOOGLE_PLACES_API_KEY` | nepovinné, živé recenze ve widgetu |

V režimu `live` se aplikace odmítne spustit bez `HASH_SALT` (≥16 znaků, ne výchozí) a bez `BASE_URL` s `https://`.

## Fly.io (připraveno `fly.toml`, Frankfurt)
```bash
fly launch --no-deploy --copy-config --name <unikátní-název>
fly volumes create plausio_data --size 1 --region fra
fly secrets set HASH_SALT="$(openssl rand -hex 24)" BASE_URL="https://<název>.fly.dev"
fly deploy
```
Nejdřív nechte `PROVIDER_MODE=dry-run` a vyzkoušejte registraci. Do `live` přepněte až po nastavení Twilio/Resend (`fly secrets set …` a `fly deploy` s `PROVIDER_MODE=live`).

## Jiný hosting (Docker)
`docker build -t plausio .` a spusťte s připojeným diskem na `/data`, např. `docker run -p 8080:8080 -v plausio-data:/data -e BASE_URL=https://… -e HASH_SALT=… plausio`. Funguje kdekoli, kde máte trvalý disk (Render, Railway s volume, vlastní VPS).

## Kontrola
- `GET /healthz` vrací `ok` (zdraví procesu a databáze).
- Po nasazení projděte: úvodní stránka → registrace → odkazy v administraci → žádost → stránka klienta.

## Zálohy
`node scripts/backup.js /cesta/zaloha.db` vytvoří konzistentní kopii za běhu. Zálohujte aspoň denně mimo stroj; databáze obsahuje osobní údaje, proto zálohy šifrujte a mažte podle stejné retence.

## Před ostrým provozem (neprovedeno)
- ověřit doménu a ochrannou známku názvu,
- obchodní podmínky, zpracovatelská smlouva, zásady zpracování osobních údajů (právník),
- ostrý test Twilio (SMS/WhatsApp, schválení šablony, registrace odesílatele) a Resend (ověřená doména, SPF/DKIM/DMARC),
- registrace u ÚOOÚ není pro tento typ zpracování obecně potřeba, ale ověřte s právníkem.
