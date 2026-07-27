# Wavecase — Local Music Player

A browser-based music player with playlists, queue, uploads, downloads,
liked songs, and a local profile — all running from three static files,
no backend required.

## Project structure

```
.
├── index.html   # Page structure / layout
├── style.css    # Theme (dark/light) and responsive layout
├── main.js      # All app logic: playback, library, storage
└── README.md
```

## Requirements

None to install — this is plain HTML/CSS/JS. You just need a modern
browser (Chrome, Edge, Firefox, or Safari).

## How to run it

Opening `index.html` by double-clicking it works for basic playback, but
a couple of features (file uploads via IndexedDB, and fetching tracks
for Download/Ringtone export) are more reliable when the page is served
over `http://` instead of `file://`. Pick whichever is easiest:

**Option A — Python (already on most machines)**
```bash
cd path/to/project
python3 -m http.server 8080
```
Then open **http://localhost:8080** in your browser.

**Option B — Node**
```bash
cd path/to/project
npx serve .
```
Then open the URL it prints (usually **http://localhost:3000**).

**Option C — VS Code**
Install the "Live Server" extension, right-click `index.html`, and choose
**Open with Live Server**.

There's no build step, no `npm install`, and no server-side code — closing
the terminal/server just stops hosting the files; it doesn't affect
anything you've saved (that lives in the browser, see below).

## Where your data lives

There's no account system or database. Everything is saved **in your
browser only**:

| Data                         | Storage        |
|------------------------------|----------------|
| Profile (name + icon)        | `localStorage` |
| Playlists                    | `localStorage` |
| Liked songs                  | `localStorage` |
| Recently played              | `localStorage` |
| Uploaded file metadata       | `localStorage` |
| Uploaded audio file contents | `IndexedDB`    |

This means your library is tied to one browser on one device. Clearing
browser data, using a different browser, or visiting from another device
will not carry your library over. The **Reset all local data** button
in the profile menu clears all of the above intentionally.

## App flow

```mermaid
flowchart TD
    A[Open index.html] --> B{Profile saved?}
    B -- No --> C[Onboarding: pick name & icon]
    B -- Yes --> D[Load library: seed tracks + uploaded metadata]
    C --> D
    D --> E[Render current view:\nLibrary / Liked / Recent / Playlist / Search]

    E --> F[Click a track]
    F --> G[Queue = all tracks in current view]
    G --> H{Track source?}
    H -- Streamed URL --> I[Set audio src to remote URL]
    H -- Uploaded file --> J[Fetch blob from IndexedDB\nand create object URL]
    I --> K[Play via audio element]
    J --> K
    K --> L[Update seek bar, timer,\nwaveform animation]
    K --> M[Add to Recently Played]

    E --> N["⋯ menu on a track"]
    N --> O[Like / Unlike]
    N --> P[Add to queue]
    N --> Q[Add to / remove from playlist]
    N --> R[Download]
    N --> S[Trim & export as ringtone clip]
    N --> T[Delete from library]

    E --> U[Upload files button]
    U --> V[Store audio blob in IndexedDB]
    V --> W[Save name/artist metadata in localStorage]
    W --> D
```

## Feature-to-limitation map

Some things people naturally expect from "a music app like Spotify"
aren't possible from a plain web page — noted here so it's clear why:

- **Login/accounts**: what exists is a local profile (name + icon) saved
  in this browser, not a real authenticated account. Real accounts with
  cross-device sync need a backend + database (out of scope for this
  static app).
- **Setting a phone's ringtone**: no website can reach into a phone's OS
  and set a system ringtone. The "ringtone" feature trims a clip and
  downloads it as a `.wav` — you set it as your ringtone yourself from
  your phone's sound settings.
- **Downloading streamed tracks**: only works when the source server
  allows cross-origin fetches (the bundled SoundHelix tracks do; the
  original freemusicarchive tracks may not — in that case it falls back
  to opening the file in a new tab).

## Browser support

Works in current versions of Chrome, Edge, Firefox, and Safari. Requires
JavaScript, `localStorage`, and `IndexedDB` to be enabled (all on by
default; private/incognito windows may clear `IndexedDB` on close).
