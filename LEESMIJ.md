# KersFM

## Starten op je eigen pc
1. Installeer Node.js (versie 18 of nieuwer) van https://nodejs.org
2. Pak de zip uit en dubbelklik op `start.bat`. Kies een DJ-wachtwoord.
   (Mac/Linux: `npm install` en daarna `DJ_PASSWORD=jouwwachtwoord npm start`)
3. Luisteren: http://localhost:3000 — DJ-paneel: http://localhost:3000/dj.html

## Online zetten
Op je eigen pc kunnen alleen jij en je eigen apparaat luisteren. Voor echte luisteraars zet je
de map op een host die Node.js draait en WebSockets ondersteunt (VPS, Railway, Render, enz.).
- Zet de omgevingsvariabele `DJ_PASSWORD` op een lang wachtwoord.
- Gebruik https. Zonder https doet de microfoon van de DJ het niet.
- Gewone webhosting met alleen PHP/HTML werkt niet.

## Draaien als DJ
1. Log in, zoek een nummer, klik op ➕ en daarna op Start. Eigen bestanden mag ook.
   Met **Kies je muziekmap** (Chrome/Edge) kies je één keer een map; daarna staat alles in de
   zoekbalk. De bestanden blijven op je computer. Na opnieuw openen kan de browser met één klik
   om toestemming vragen.
2. Klik op Ga live. Laat het tabblad open (Chrome of Edge werkt het best).
- **PC-audio** (Chrome/Edge): zendt het geluid van een tabblad of van de hele computer uit, bijvoorbeeld
   uit een DJ-programma. Niet voor Spotify: dat mag niet van Spotify, ook niet met een licentie.
3. Microfoon aan = muziek gaat vanzelf zachter. Draag een koptelefoon.
Er kan één DJ tegelijk live zijn. Alle DJ's gebruiken hetzelfde wachtwoord.

## Spotify-knoppen
Bij het nummer dat speelt, in 'Net gedraaid', de top 10, de Kersttop 50 en het nummer van de week
opent **Spotify** een zoekopdracht naar dat nummer. Er wordt niets van Spotify uitgezonden.

Een DJ kan in de zoekbalk ook een Spotify-nummerlink plakken: dan wordt op die titel gezocht in de
eigen muziekmap en op Audius.

## Nummers bewaren
Bij nummers waarvan de artiest op Audius downloaden toestaat staat een ⬇-knop. Het nummer komt in de
gekozen muziekmap (anders bij de downloads). Spotify en YouTube worden niet gedownload.

## Het DJ-menu
Bovenaan een vaste balk met Ga live, microfoon, praatknop, meters en resterende tijd. Drie pagina's:
**Live** (alles tijdens het draaien op één scherm: links muziek en PC-audio, midden de twee decks,
de mixschuif en de playlist, rechts verzoekjes, chat, groetjes, jingles en volume), **Show** (poll, quiz,
Top 10, Kersttop) en **Instellingen** (accounts, chatbeheer, schema, profiel, YouTube, statistieken,
herhalingen). Nieuwe berichten geven een stipje op het tabblad.

## Als er geen DJ is
- Uitzendingen van minstens een minuut worden opgenomen en daarna herhaald (nieuwste eerst).
- Zijn er geen opnames, dan speelt de site nonstop populaire nummers van Audius.
  Uitzetten: omgevingsvariabele `AUTODJ=0`.
- Op het gratis plan van Render verdwijnen opnames als de server in slaap valt of opnieuw
  deployt. Wil je ze bewaren, dan heb je een betaald plan met een schijf nodig (zet `REC_DIR`
  op de map van die schijf).

## Top 10 en muzieknieuws
- Luisteraars hebben 5 stemmen. In het DJ-paneel kun je nummers weghalen of de lijst leegmaken.
  De stemmen staan in een bestand; op het gratis plan van Render zijn ze weg na slapen, pauzeren
  of een nieuwe deploy (zet `DATA_DIR` op een vaste schijf om ze te bewaren).
- Het nieuws komt elke 30 minuten uit de RSS-feeds van Festivalinfo en Podiuminfo. Berichten worden
  in hun geheel getoond, zoals hun voorwaarden vragen:
  https://www.festivalinfo.nl/informatie/rss_festivalinfo/

## Extra's
- **Luisteraars:** live poll, raad het nummer, shoutouts, uitzendschema, DJ-profielen, luisterpunten,
  kleurthema's, kersenregen bij veel reacties, Kersttop 50 (november en december) en een aftelklok (december).
- **DJ's:** poll en quiz starten, shoutouts afvinken, schema en profiel invullen, nummer van de week
  kiezen, extra geluidseffecten en statistieken per uitzending.
- Let op: schema, profielen, punten van de quiz, statistieken en stemmen staan op de server. Op het gratis
  plan van Render zijn ze weg als de server in slaap valt of opnieuw start. Voor echte opslag: een
  betaald plan met schijf en `DATA_DIR` daarop. Luisterpunten staan in de browser van de luisteraar.

## Op je eigen VPS (Linux)
1. Laat een subdomein (bv. `radio.jouwdomein.nl`) met een A-record naar het IP van de VPS wijzen.
2. Installeer Docker (https://docs.docker.com/engine/install/) en zet deze map op de VPS.
3. `cp env.voorbeeld .env` en vul `DOMAIN` en `DJ_PASSWORD` in.
4. `docker compose up -d --build`
Alles (schema, stemmen, opnames) blijft nu bewaard. Gebruik je al een webserver op poort 80/443,
haal dan de `caddy`-service weg en stuur vanuit je eigen webserver door naar poort 3000
(inclusief WebSockets).

## Live op YouTube
- Zet in YouTube Studio livestreamen aan (minimaal 16 jaar; de eerste keer duurt dat tot 24 uur),
  kopieer de streamsleutel en zet hem zelf in `.env` bij `YT_STREAM_KEY`. Daarna
  `docker compose up -d`. In het DJ-paneel staat dan **Start op YouTube**.
- YouTube scant livestreams en kan ze stoppen bij beschermde muziek, ook met een licentie.
  Gebruik muziek die daar mag. Met `MUSIC_DIR` speelt nonstop alleen je eigen map.

## DJ-accounts en chat
`DJ_PASSWORD` is het hoofdwachtwoord. Log daarmee in en maak bij **Beheer > DJ-accounts** voor elke DJ
een eigen naam en wachtwoord. Verwijderen gooit die DJ er meteen uit. Geef het hoofdwachtwoord niet door.
Op gratis Render verdwijnen accounts bij een herstart; op een VPS blijven ze bewaard.
Scheldwoorden worden sterretjes; extra woorden vul je bij **Chatbeheer** in. 🚫 blokkeert 15 minuten.

## Eigen DJ-menu
Elke DJ kan met **🎨 Weergave** kiezen waar elk onderdeel staat (links, midden, rechts, Show,
Instellingen of verborgen), de volgorde, een kleur, compact, en de linker en rechter kolom omwisselen.
Dit wordt per DJ-naam bewaard op de server.

## Discord-melding
Maak in Discord bij je kanaal een webhook (Kanaal bewerken > Integraties > Webhooks), kopieer de URL en
zet die zelf in `.env` bij `DISCORD_WEBHOOK`. Deel die URL met niemand.

## Melding in de browser
Luisteraars kunnen 🔔 aanzetten. Dat werkt zolang de pagina nog ergens open staat (ook op de
achtergrond), niet als die gesloten is. Op iPhone is de knop er meestal niet.

## Donatieknop
Zet je eigen betaallink (https) in `.env` bij `DONATE_URL` en doe `docker compose up -d`.
Leeg = geen knop. Vraag BumaStemra eerst schriftelijk of donaties bij het hobbytarief mogen:
als ze als inkomsten tellen, geldt het duurdere bedrijfsmatige tarief.

## Muziek en rechten
- De zoekbalk gebruikt Audius (gratis, vooral onafhankelijke artiesten). Hun muzieklicentie staat
  streamen door apps toe; internetradio wordt er niet met naam in genoemd.
  https://openaudiofoundation.org/open-music-license.pdf
- Spotify mag niet worden uitgezonden (voorwaarden van Spotify). Daarom speelt de site geen
  Spotify-audio af; Spotify-links zijn alleen voor verzoekjes en je setlist.
- Zend je openbaar muziek uit, dan heb je in Nederland in principe een webradiolicentie nodig
  van BumaStemra én Sena: https://www.mijnlicentie.nl
- Gebruik muziek die je legaal hebt, en kijk of je licentie uitzenden van die bestanden dekt.
- Zonder licentie kun je testen met eigen muziek of muziek waarvan de maker uitzenden toestaat.
