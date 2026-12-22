# GenreSplit — Spotify genre app

Een mobiele webapp (PWA) die werkt op Android en iPhone. Je kunt hem via de browser openen en aan het startscherm toevoegen. Synchroniseren gebeurt alleen als je zelf op de knop drukt.

## Wat werkt
- Spotify-account koppelen via OAuth.
- Gelikete nummers ophalen.
- Artiestgenres opvragen en tracks indelen in een hoofdgenre.
- Genres handmatig aanpassen per nummer.
- Per genre een nieuwe privéplaylist maken in Spotify.
- Geen automatische achtergrond-sync; de gebruiker start elke run zelf.

## Eerst instellen: Spotify Developer
1. Ga naar https://developer.spotify.com/dashboard en maak een Spotify-app.
2. Open de app-instellingen en voeg als Redirect URI exact toe: `http://localhost:3000/auth/callback` (voor lokaal testen).
3. Kopieer de Client ID en Client Secret.
4. Kopieer `.env.example` naar `.env` en vul beide waarden in. Stel ook een lange willekeurige `SESSION_SECRET` in.
5. Voer uit:
   ```bash
   npm install
   npm start
   ```
6. Open http://localhost:3000.

## Op je telefoon
Voor gebruik op Android en iPhone moet je de app op een HTTPS-host zetten. Stel daar `SPOTIFY_REDIRECT_URI` in op `https://JOUW-DOMEIN/auth/callback` en voeg precies die URL ook toe in het Spotify Developer Dashboard. Zet secrets uitsluitend als server environment variables, nooit in de browsercode. Open daarna de HTTPS-site op je telefoon en kies in de browser "Toevoegen aan startscherm".

## Deploy (bijv. Render)
- Maak een Node web service vanuit deze map/repository.
- Build command: `npm install`
- Start command: `npm start`
- Voeg environment variables toe: `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI`, `SESSION_SECRET`.
- Gebruik HTTPS redirect URI van de uiteindelijke service en voeg die toe aan Spotify Dashboard.
- De standaard express-session MemoryStore is alleen geschikt voor een kleine test. Voor productie met meerdere instanties of langdurige sessies moet je een persistente session store gebruiken.

## Belangrijke grenzen
- Spotify moet de app toegang geven tot `user-library-read`, `playlist-modify-private` en `playlist-modify-public`.
- Spotify kan in development mode beperkingen opleggen aan toegestane gebruikers en API-toegang. Spotify bepaalt die toegang; de app kan die niet omzeilen.
- De Spotify Web API kan voor sommige apps of accounts geen artiestgenres teruggeven. In dat geval kunnen veel nummers onder "Overig" vallen. De app gebruikt geen verzonnen genredata.
- De app maakt nieuwe privéplaylists aan en overschrijft of verwijdert bestaande playlists niet.
- Voor een echte publieke release zijn een persistente sessieopslag, privacyverklaring, foutafhandeling/limietbeheer en eventuele Spotify app-review nodig.
