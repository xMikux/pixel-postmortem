# Pixel Postmortem

[繁體中文](README.md) | English

An investigation game based on a real cloud breach. Walk through pixel-art rooms one at a time, replay each step the attacker took, collect the evidence, and work out how it happened.

**[Play now: pixel-postmortem.pages.dev](https://pixel-postmortem.pages.dev/)**

![The Public Lobby, where the investigation starts (text hidden)](.github/readme/lobby-en.png)

## What it is

A single-player pixel RPG based on real security incidents that Zeabur disclosed: two intrusions, in August and October 2026. You play the investigator who arrives afterwards and follows the attacker's route from the Public Lobby through each room: five in Chapter 1, a back alley in the interlude, and three in Chapter 2. It is an unofficial project, pieced together from public sources.

- **Replays**: every room has a log fragment. Examine it and the replay starts: you control the attacker's translucent shadow and play through that part of the incident, such as taking down a service, trying keys, digging through settings, dodging scans, sending commands to regions, or downloading data. If you fail, you can retry right away with no penalty.
- **Evidence cards**: clearing a replay earns an evidence card with two or three sentences of fact, a link to the original source, and a Wayback Machine copy. There are 18 cards, kept in your bag. Where public sources leave a gap, the card says so plainly ("not confirmed in public sources").
- **Travel map**: moving between rooms plays a short walk across a map, so you can see where you are on the attack route.
- **Impact & Root Causes**: once both intrusions are replayed, you go up to the rooftop and place evidence cards on five pedestals, one for each root cause.
- **Your Turn to Defend**: now you are the security lead. Pick three of six defenses to build, then let the attacker's shadow run the same route again and see what holds.
- **And then**: after the investigation there is an ending, plus a few corners to wander at your own pace. We'll leave those for you to find.

The main story takes about 12 to 14 minutes. Exploring the other corners takes longer.

- Available in Traditional Chinese and English; switch on the title screen.
- Plays in desktop and mobile browsers.
- Progress is saved automatically in this device's browser; press "Continue" next time. Clearing the site's data also clears your progress.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src=".github/readme/title-en.png" alt="Title screen"><br>Title screen: pick a language, one of 12 characters, and a nickname</td>
    <td width="50%"><img src=".github/readme/replay-en.png" alt="Replay: dodging the scans (text hidden)"><br>A replay: steer the shadow out of the flashing red scan zones</td>
  </tr>
  <tr>
    <td><img src=".github/readme/room-en.png" alt="Replay: searching internal settings (text hidden)"><br>Another room's replay: dig through filing cabinets and terminals for clues</td>
    <td><img src=".github/readme/evidence-en.png" alt="Evidence cards in the bag (contents kept secret)"><br>Evidence cards: each has the facts, the original source, and a Wayback copy</td>
  </tr>
  <tr>
    <td><img src=".github/readme/travel-map-en.png" alt="Travel map (stop names hidden)"><br>Travel map: every stop on the attack route</td>
    <td><img src=".github/readme/defend-en.png" alt="Your Turn to Defend (text hidden)"><br>Your Turn to Defend: six defenses, budget for three</td>
  </tr>
</table>

## Controls

- **Keyboard**: arrow keys or WASD to walk; Space or Enter to look, talk, or go through a door. M opens the map, B opens the bag, Esc closes a panel.
- **Mouse**: click the floor to walk there; click something to walk over and look at it.
- **Touch**: tap the floor to walk and tap things to look at them. Dragging on the left half of the screen brings up a virtual joystick (you can turn it off in Settings). During dialogue, the button in the bottom right becomes "Next."

## Background

It began as a multiplayer game for a live presentation: the audience joined the same pixel world from their phones and played along during the talk. Afterwards it was rewritten as a single-player game, so anyone can play it from start to finish on their own.

The art was generated with PixelLab, then picked and touched up one by one. The code and text were written by several AI agents directed by the author. The process is recorded in *The Developer's Den* inside the game.

## License and credits

- Code: MIT, copyright xMikux. See [`LICENSE`](LICENSE).
- Text content (`public/content/`): MIT. Quotations from reports and announcements on the evidence cards belong to their original sources.
- Art (`public/assets/`) and the original audio (`public/audio/original/`): All rights reserved.
- Other music and sound effects keep their own licenses (CC0 or CC BY 4.0); the font, Cubic 11, is under the SIL OFL 1.1. The author, source, and any changes for every track are listed in [`public/content/shared/credits.json`](public/content/shared/credits.json), and on the in-game About page.
- Written report (`report/`): All rights reserved. See [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md#書面報告-written-report).
- The full notes (in Chinese and English) are in [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md).

## Privacy

The site uses Simple Analytics to measure traffic and anonymous gameplay events. It uses no cookies, records no IP addresses, and collects no nicknames or personal data. To stop sending gameplay events, turn off "Anonymous analytics" in Settings. The in-game About page has the details.

The in-game feedback link opens a form hosted by Tally, and your answers are stored by Tally. The form accepts responses until January 31, 2027, 23:59 Taiwan time (UTC+8).

## Development

To run it locally, run the tests, edit content, or deploy, see [`DEVELOPMENT.md`](DEVELOPMENT.md) (in Traditional Chinese).
