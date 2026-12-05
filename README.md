# 🎭 Mafia: web version (phone + PC)

A Mafia party game that runs in any browser, with text chat, voice chat and a private Mafia channel.
It's free to host.

## Features

- **Login:** Game ID + name + password. No accounts or email. If someone presses Back, refreshes or loses signal, they're put straight back into their game. They can also rejoin from another device with the same name and password.
- **Roles:** Mafia, Doctor and Detective, plus Villagers. Roles are **never revealed on death**. They're only shown to everyone when the game ends.
- **Night:** Town chat and voice close. The Mafia get a **private text and voice channel** that only they can see and hear. The Doctor and Detective act silently.
- **Day:** Everyone discusses in Town chat and Town voice. Then there's an open vote, with an option to skip. Eliminated players can listen but can't talk. They get their own Graveyard chat.
- **Host:** Whoever creates the game is host. If the host dies, leaves, or is offline for more than 30 seconds, the host role passes to the next player in join order.
- **Temporary data:** Everything is kept in server memory only. When a game ends, the host can **close it for everyone**, which deletes it immediately. Otherwise it's deleted 15 minutes after it ends, or after **1 hour with no player activity**.
- **Works on phone and PC:** The layout adapts to the screen. On phones, the screen stays awake and gives a short vibration when the phase changes.
- **6 themes, picked by the host for everyone:** 🎩 Old Mafia (default, with a photo backdrop and gold plate buttons), 🎭 Classic Noir, 🧢 Smoke & Steel, 🍝 La Famiglia, 🤡 Epic Funny and ⚔️ Mighty Legends. Each has its own drawn background scene, fonts, buttons, role icons and jokes.
- **Pop-up moments:** a big animated moment for nightfall, deaths, saves, vote-outs and wins, with the victim's picture.
- **Profile pictures:** each player picks one of 12 drawn characters, or takes or uploads a photo. The photo is shrunk to a tiny file.
- **Sounds:** real voice actors (a different one per theme: Mobster, British, Default, Singer), real screams and gunshots, plus effects made in code. Game moments play automatically, and a 🔊 Sounds menu above the chat holds about 60 more that everyone hears. Players can record their own "last words", which play when they die. Each player can turn sounds off under ☰. Sources and licences for the recordings are in `public/sfx/CREDITS.md`: keep that file and `LICENSE-GFDL-1.2.txt` in the repo.
- **Chat extras:** quick emoji reactions, and themed wording for game messages.
- **Host controls:** start, skip to voting, +30 s, end the game, new game with the same players, and close the game for everyone (which deletes it).

## Deploy it free (about 10 minutes)

You need a free **GitHub** account and a free **Render** account. You don't need a credit card.

1. **Put the code on GitHub.**
   - Go to github.com → **New repository**, name it `mafia-game` → Create.
   - Click **"uploading an existing file"**, drag in everything from this folder (not `node_modules`), and click **Commit**.
2. **Create the server on Render.**
   - Go to render.com → sign in with GitHub → **New +** → **Web Service** → pick your `mafia-game` repo.
   - Settings: Runtime **Node**, Build command `npm install --omit=dev`, Start command `node server.js`, Instance type **Free**.
   - Click **Create Web Service**. After a couple of minutes you get a link like `https://mafia-game-xxxx.onrender.com`.
   - (Alternatively, use **New + → Blueprint**. It reads `render.yaml` and fills these in for you.)
3. **Play.** Open the link, tap **Create game**, and share the Game ID or link with your friends.

### Free TURN relay for voice on mobile data (recommended, also free)

Voice goes directly between players' browsers. On some mobile networks and office Wi-Fi a direct connection isn't possible, so you need a relay (a "TURN server").

1. Sign up for **Metered Open Relay**, which has a free plan with 20 GB a month: https://www.metered.ca/tools/openrelay/
2. In their dashboard, copy the **TURN credentials API URL**. It looks like `https://YOURAPP.metered.live/api/v1/turn/credentials?apiKey=XXXX`.
3. In Render → your service → **Environment**, add `TURN_CREDENTIALS_URL` = that URL → Save. The service restarts by itself.

You can also use any other TURN server by setting `TURN_URLS` (comma-separated), `TURN_USERNAME` and `TURN_CREDENTIAL`.

## Good to know about the free server

- **First load can be slow.** After 15 minutes with nobody connected, Render's free server goes to sleep. The next visit wakes it up, which can take up to about a minute. While a game is being played it stays awake.
- **Sleeping wipes games.** If *everyone* closes the game for 15 minutes or more, that game is gone. That fits "temporary data", but it means you can't pause a game overnight.
- **Voice works best with up to about 12 players.** Each player sends their voice directly to every other player. Text chat and the game itself support up to 16 players.
- **Mobile browsers need HTTPS for the microphone.** Your onrender.com link already has it.

## How a game plays

| Phase | What happens | Chat / voice |
|---|---|---|
| Lobby | Host picks the number of Mafia (or Auto), whether to include the Doctor and Detective, and the timers. Needs 4+ players. | Everyone |
| Night | Mafia tap **Kill** on a target. If they don't agree, a random pick is made from their top choices. The Doctor taps **Protect**. The Detective taps **Investigate** and privately sees *Mafia* or *not Mafia*. The night ends early once everyone has acted (after at least 15 s). | **Mafia only** (private). Everyone else is silent. |
| Morning | "X was killed" or "Nobody died". No role is shown. | |
| Day | Discussion. When more than half of living players tap **Ready to vote**, or time runs out, voting starts. The host can also start it. | Living players talk. The dead listen only. |
| Vote | Tap **Vote** on a player, or **Skip**. Votes are public. Most votes is out. A tie, or as many Skip votes, means nobody is out. No role is shown. | Same as day |
| End | **Town wins** when all Mafia are out. **Mafia wins** when they equal or outnumber everyone else. All roles are revealed. The host can start a new game with the same players. | Everyone |

Doctor rules: they can't protect the same person two nights in a row, and they can protect themselves only once.

## Run it on your own computer

```bash
npm install
npm start          # http://localhost:3000
npm test           # rules + simulated players
```

To test voice between phones on the same Wi-Fi you need HTTPS, so it's easiest to test voice on the deployed Render link.

## Files

- `server.js`: web server, real-time connections, login and rejoin, cleanup timers, voice relay
- `game.js`: the rules (roles, night, voting, wins, host hand-over, who can see and hear what)
- `public/`: the game page (`index.html`, `style.css`, `app.js`, `voice.js`, `art.js` for the drawn scenes and characters, `img/` for the Old Mafia backdrop)
- To use your own picture for a theme, put it in `public/img/` and point that theme's `.scene` background at it in `style.css`. See the Old Mafia section there.
- `test/test.js`: automated tests

## Security notes

- Every role, night action and Detective result is checked on the server. Each player's browser only ever receives what that player is allowed to know, so it can't be found by "inspecting" the page.
- Passwords are hashed and only kept for the life of the game.
- The server only connects voice between players who are in the same channel at that moment. When the phase changes, every voice connection is closed and rebuilt.
