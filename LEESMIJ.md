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

## Als er geen DJ is
- Uitzendingen van minstens een minuut worden opgenomen en daarna herhaald (nieuwste eerst).
- Zijn er geen opnames, dan speelt de site nonstop populaire nummers van Audius.
  Uitzetten: omgevingsvariabele `AUTODJ=0`.
- Op het gratis plan van Render verdwijnen opnames als de server in slaap valt of opnieuw
  deployt. Wil je ze bewaren, dan heb je een betaald plan met een schijf nodig (zet `REC_DIR`
  op de map van die schijf).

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
