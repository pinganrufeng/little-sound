# Version history · 更新记录

This is the story of 小音 Little Sound: what each version changed, and why. The newest is at the top.

If you only want to know what's new, the table below is enough. Each full entry has the same parts:

- **Why:** what was wrong, or what somebody asked for
- **What we found:** what we learned while looking into it, with measurements
- **What changed:** what is different in the app
- **How it was checked:** what was tested, and what nobody has tried yet

Three words come up often. A *stem* is one part of a song, such as the vocals. *SDR*, in dB, measures how
clean a split is, and higher is better. The *E7440* is the laptop the app has to run well on, a Dell with
8 GB of memory and no graphics card.

想快速了解每个版本，看下面的表格就够了。详细记录写的是每次更新的原因、发现、改动和测试。

| Version | Date | In short |
|---|---|---|
| [3.4.0](#340--2026-12-27-tutorials-inside-the-app-and-dragging-that-works) | 2026-12-27 | Tutorial videos and a feedback button in Settings; dragging songs and sections works in the installed app |
| [3.3.0](#330--2026-12-26-a-set-in-one-file-and-an-app-for-the-stage) | 2026-12-26 | Save a set as one file for another PC; an Android app that keeps the click going in a pocket |
| [3.2.0](#320--2026-12-26-the-stage-on-every-tablet) | 2026-12-26 | The singer and the band follow Live mode on their own tablets, ask for things, and hear the click |
| [3.1.0](#310--2026-12-25-a-real-stage) | 2026-12-25 | Live mode gets a stage, lyrics and the arrangement in words; icons on the stems |
| [3.0.1](#301--2026-12-24-every-page-waits-for-you) | 2026-12-24 | Settings open over your page, a ← button, and every page keeps its place |
| [3.0.0](#300--2026-12-24-sixteen-things-at-once) | 2026-12-24 | Faster splits, drums and vocals split further, arranging on the song page, updates inside the app |
| [2.1.0](#210--2026-12-23-the-cleaner-split-as-an-add-on) | 2026-12-23 | A cleaner guitar and piano split, as an add-on |
| [2.0.0](#200--2026-12-23-it-shows-what-it-hears) | 2026-12-23 | Click an instrument and see the notes it plays, with the song's chords |
| [1.9.0](#190--2026-12-23-foot-pedal-and-midi-keyboard) | 2026-12-23 | Control Project mode with a foot pedal or a MIDI keyboard |
| [1.8.0](#180--2026-12-23-your-arrangement-as-one-file) | 2026-12-23 | Save an arrangement as one audio file |
| [1.7.0](#170--2026-12-23-arrangements-you-can-trust-on-a-stage) | 2026-12-23 | Pausing no longer loses your place, plus hold, repeats and several arrangements per song |
| [1.6.0](#160--2026-12-22-sections-arrangement-and-volume-automation-tap-tempo-that-carries-on) | 2026-12-22 | Name the sections of a song, put them in any order, and draw the volume of each stem |
| [1.5.1](#151--2026-12-22-count-in-at-the-songs-real-speed-hi-hat-snare-or-sticks) | 2026-12-22 | Count-in at the right speed for slow songs, with hi-hat, snare or sticks |
| [1.5.0](#150--2026-12-21-import-your-own-stems-8-or-16-grid-lines-per-bar) | 2026-12-21 | Make a song from stems you already have |
| [1.4.5](#145--2026-12-21-move-songs-in-the-set-list-name-your-loops) | 2026-12-21 | Move songs in the set list and name your loops |
| [1.4.4](#144--2026-12-20-zooming-the-waveform-is-easy-to-find) | 2026-12-20 | Zoom buttons for the waveform |
| [1.4.3](#143--2026-12-20-live-mode-pauses-on-the-next-bar-line) | 2026-12-20 | A pause on stage waits for the next bar line |
| [1.4.2](#142--2026-12-20-design-mode-and-live-mode) | 2026-12-20 | Separate Design and Live modes |
| [1.4.1](#141--2026-12-20-pick-the-next-song-without-stopping-the-music) | 2026-12-20 | Pick the next song without stopping the music |
| [1.4.0](#140--2026-12-20-songs-start-on-the-first-beat-count-in-into-the-song-clearer-grid) | 2026-12-20 | Songs start on the first beat, with a 4 or 8 beat count-in |
| [1.3.1](#131--2026-12-20-find-any-song-in-a-project) | 2026-12-20 | Search for a song in a set |
| [1.3.0](#130--2026-12-20-project-mode-for-playing-live) | 2026-12-20 | Project mode, for playing a whole set live |
| [1.2.0](#120--2026-12-19-cleaner-instrumental-high-quality-on-4-gb-pcs-metronome-and-tempo) | 2026-12-19 | A cleaner instrumental, a metronome, and tempo changes |
| [1.1.1](#111--2026-12-19-engine-start-fix) | 2026-12-19 | Fixed the engine not starting on slow PCs |
| [1.1.0](#110--2026-12-19-high-quality-separation-chain) | 2026-12-19 | Better models, so the stems are cleaner |
| [1.0.4](#104--2026-12-19-playback-never-stops-on-its-own) | 2026-12-19 | Music keeps playing when you change screens |
| [1.0.3](#103--2026-12-19-listen-while-it-splits) | 2026-12-19 | Listen while the song is still splitting |
| [1.0.2](#102--2026-12-19-run-on-4-gb-pcs) | 2026-12-19 | Works on PCs with 4 GB of memory |
| [1.0.1](#101--2026-12-18-cpu-fallback-and-try-again) | 2026-12-18 | Switches to the CPU when the graphics chip fails |
| [1.0.0](#100--2026-12-18-first-version) | 2026-12-18 | The first version: four stems, a mixer and downloads |

Ideas that are not built yet are under [Still to come](#still-to-come), at the end.

---

## 3.4.0 · 2026-12-27: tutorials inside the app, and dragging that works

**Why:** 顾平安 wanted "tutorials running through how to use the major features in the app", offered the first time somebody
opens it and easy to ignore, with a button in Settings for later. Then: "is there a way to reach out maybe from the
app", first to GitHub, and then "I think email is better". And before the release: "run through the software to see if
there is any bug. Make sure you can actually move the song up the list just by dragging, not only by click or using the
keyboard. The same applies for the section part when placing it into the arrangement box."

**What we found:**
- Dragging songs and sections had never worked in the installed app. Windows gives every drag that a page starts to the
  window, because the window accepts dropped files. In a browser, where we test, it always worked. So the ▲ ▼ keys
  of 1.4.5 covered up a bug: we had put it down to a touchpad being fiddly.
- After you touched a volume slider with the mouse, the slider kept the keyboard. Space did nothing any more, and neither did
  a foot pedal that works like a keyboard. On a stage that means the pedal is dead after one volume change.
- F5, Ctrl+R and the right-click menu could reload the page inside the window, which stops the music.
- Deleting a song while it was being split further showed an error for a song that no longer exists.
- The first time a song's beat was measured, a change made to the song in the same few seconds could be lost.
- GitHub issues need an account and are public, so they don't suit the people who would write to us. An email does.

**What changed:**
- 14 short **tutorials**, about 23 minutes in all, with an English voice and subtitles in English and 中文. The overview
  comes with the app. The others are downloaded from the public page the first time you watch one, checked by their
  SHA-256, and kept until you delete them (`tutorials/`). They also carry on after a broken connection.
- Somebody who opens the app for the first time is asked once whether they want to see the overview.
- **Send feedback** in Settings opens the email program with a message to pinganrufengstudios@gmail.com already started: the
  version of the app and of Windows, the memory and the last error. Song names and folders are taken out first, and
  the user sends it (`feedback.py`). Without an email program, the address and the details can be copied. The address is also
  on the page that appears when the engine doesn't start.
- Songs, sections and blocks are dragged with our own code now (`dragList.ts`), not with the browser's. A line
  shows where the thing will go, long lists scroll along, and Esc stops it.
- Sliders, lists and tick boxes let go of the keyboard after the mouse used them (`keys.ts`). F5, Ctrl+R and the
  right-click menu no longer do anything in the app, except copy and paste in text boxes.
- Buttons that are switched on stay readable, also under the mouse.

**How it was checked:** dragging was tried with a real mouse press, move and release: first to last, last to first, to the middle,
outside the list, a section to the start and the end, a block forward and back, and typing in a section's name afterwards. A
program then pressed about 2,100 random buttons, keys and sliders on every page in both languages, each time on a copy of real songs. That
is how the last two bugs above were found. The videos were downloaded, played, deleted and downloaded again. Not tried yet:
opening the email program on a real Windows PC, and dragging with a finger on a touch screen.

---

## 3.3.0 · 2026-12-26: a set in one file, and an app for the stage

**Why:** 顾平安: "how do I save a set... maybe if I want to open it in another laptop", "just like an FL Studio
file for a project contains all its audio and flp, which you can send as a single file, and it opens on whatever
laptop you are using so far it's the same version". And from the plan of 3.2: "how do we create a version for
Android that shows the live section", with the click in the singer's earbuds. A browser can't do two things that
matter on stage: keep the screen on, and keep a click going with the screen off.

**What we found:**
- A set by itself is a small text file. The songs, with their stems, are the big part: a few minutes of
  music in every stem, stored as FLAC. So the file isn't packed any smaller; that would only take longer.
- A page in a phone thinks it is hidden when the screen goes off. Its timers slow down to one a second, and after
  five minutes to one a minute. The app tells the page that it can still be seen, and holds the phone awake.

**What changed:**
- **Save as one file**, next to each set in Project mode (`setfile.py`). It takes the songs with their stems, both
  splits, loops, arrangements, volumes, lyrics, notes and chords. Tempo copies are left out, since they are made again.
- **Open set file** adds the set. Nothing that is already there is changed: a song that is exactly the same is used
  as it is, and one that differs is added next to it. The songs appear only when all of them are unpacked and checked,
  so a damaged file or a cancelled one leaves nothing behind.
- The Android app **Little Sound Stage** (`android/`), small because it shows the same page as a browser. The screen
  stays on, the click goes on with the screen off, and it finds the laptop again by itself, even when
  its address has changed. The delay of the earphones is kept in the app.
- The laptop itself gives the app to Android tablets, from the page that the QR code opens. No internet needed.
- The laptop answers when the app asks the network who is sharing. The answer has no code in it.

**How it was checked:** the set file was saved in one copy of the app and opened in an empty one: every file the same, with the
arrangement and lyrics, and it played. Then: the same set again, a changed set, a changed song, a file cut short, one wrong
byte, a file from a newer version, names that point outside the folder, cancelling, all without a trace left behind.
The Android app was tried on an emulated phone (Android 14) with its screen off for 400 seconds and asked into deep sleep:
665 beats, none missed, at worst 7 ms off. Not tried yet: a real phone, Bluetooth earphones, phones that close apps
to save the battery, and a real set carried between two laptops.

---

## 3.2.0 · 2026-12-26: the stage on every tablet

**Why:** 顾平安: "the singer uses his tab right... the arrangement that concerns the singer is mostly the
live screen. Even other band members should be able to see the live screen except that they have limited
controls. It's I, the main sound guy with my system, that has the main control." And: "he should be able to
click the song he wants next... then I will accept before the song ends. If they cancel the request I should
see request cancelled so that I won't be taken unawares." And: "he should be able to hear clicks through his
phone", with the delay set by each person at rehearsal. The other requests are Claude's suggestions.

**What we found:**
- A click sent over Wi-Fi would stumble. So the laptop sends only the plan of the song, and each device
  makes its own click and moves its own lyrics by a shared clock. If the Wi-Fi drops, they carry on.
- The clock of a window and the clock of Windows drift apart while the app stays open, and in our Python
  the time of day can be coarser than a click needs. Now the engine has one steady clock, and the laptop's
  own window measures itself against it just like the tablets do.
- The first readings of a phone's sound clock can be 20 ms out. The click now uses the middle one of several,
  and plans again when they change. Before this the first click was 20 ms off, now it is within 0.2 ms.

**What changed:**
- **Tablets** in Live mode turns sharing on and shows a QR code. A tablet or phone on the same Wi-Fi opens
  the stage in its browser. Nothing to install, and no internet needed.
- The tablet page (`app/src/stage`) shows the stage, the song in words, the lyrics or the chords, and the next song.
- The singer can ask for: a song next, once more, hold here, go to a part, finish after this part, the next song
  higher, lower, faster or slower, not ready, and more or less of a sound. The band can hold, say "not ready" and
  ask about the sound.
- A request is a bar on the laptop with **Accept** (Y) and **Not now** (N). Taken back before an answer, it
  says "Request cancelled" until you have seen it. Taken back after you accepted, you choose whether to
  go back. Nothing changes by itself. A request nobody answers ends with the song or the part.
- **In my ears** plays the click on that device, with its own volume and delay, and a small extra for a single song.
  **Play a beat** on the laptop gives everybody a steady beat to set it to.
- Live mode can hold a part, play it once more, or finish after it, also when no loop was set.
- Fixed, from 3.1.0: with **Chords** on in Live mode, a song with lyrics showed its lyrics several times and could
  hide the chords. Two parts of the page had been given the same name.
- Sharing is a second, small server (`stage.py`) which only runs while it is on. It needs the code, can't reach the
  library, and can't play or stop anything. **New code** sends everybody out, and **Stop sharing** closes it.

**How it was checked:** the laptop's screen with a singer's and a band member's page open in real browsers on
one computer: their place in the song within 0.2 ms of the laptop's, clicks within 0.2 ms, every kind of answer,
cancelling before and after, late answers, a connection frozen for 9 seconds, and clocks set 7 seconds apart.
The older features were tested again. Not tried yet: real tablets and phones, a real Wi-Fi with several
people on it, Bluetooth earphones, and the Windows Firewall question.

---

## 3.1.0 · 2026-12-25: a real stage

**Why:** 顾平安: "For the live mode let the background have like a stage design with piano guitar bass
drum and stuff. Not in the design but live mode. Also for the stems, as icons to them not just text.
Also in the live mode, let the arrangement be written out, like intro, lyrics twice, coda, as text, so it
would be obvious." The lyrics and keeping the screen on were Claude's suggestions, and this goes with them.

**What we found:**
- Nothing kept the laptop awake. Windows could switch the screen off in the middle of a song.
- Lyrics in their written order are wrong as soon as an arrangement jumps: the line underneath is not the
  next one to sing. So in Live they are listed in the order the arrangement plays them.
- The blur behind the cards would have hidden the band, so Live mode has none.

**What changed:**
- Live mode has a drawn stage (`StageScene.tsx`): grand piano, guitar, bass, drum kit, keyboard, congas,
  microphone, amps, curtains and lights, in the colours of the theme. An instrument is lit while its stem
  can be heard and is sounding at that moment. Muting a stem puts its light out.
- The song is written out in words. The same section several times in a row is written once ("Hook twice"),
  and the part playing shows which time it is. Loops are written the same way.
- Lyrics (`Lyrics.tsx`, `lyrics.ts`): paste them in Design or on the song page, press ↓ as each line begins
  and ↑ to go back one. Correcting a word keeps the times. `[Chorus]` makes a heading. Text with .lrc times
  keeps them. Clearing the times asks first.
- Each stem has an icon in the mixers, the arrangement, Sample and the download window. For stems you
  brought yourself it comes from the name you gave them, in English or Chinese.
- The screen stays on while a song plays and while Live mode is open. Windows is told every 30 seconds, so
  nothing stays switched on by mistake afterwards.

**How it was checked:** in the real app with demo songs: lighting, muting, both languages, the light and
ember themes, screens down to 1024 × 700, loops, sections, an arrangement with a repeated section, lyrics
with and without times. With the processor slowed four times, the picture moved as smoothly with the stage
as without it. The tests of the older features were run again. Not tried yet: the E7440 itself, the screen
staying on during a real set, and timing the lyrics of a real song.

---

## 3.0.1 · 2026-12-24: every page waits for you

**Why:** 顾平安, on the first evening with 3.0.0: "the setting page is not supposed to make the former
page I was on disappear". And: "if I am working on samples and I click settings, there is no way for me
to go back… and not only settings, others are like that too."

**What we found:** only the song page and Project mode stayed open in the background. Home, Sample,
Reference and History were thrown away as soon as you left them, with their choices and searches.
Sample and Reference have no tab either, so the only way back was through Home.

**What changed**
- Settings open in a panel over the page you are on. ✕, Esc or a click beside it closes it. The music
  plays on, and keys pressed inside the panel don't reach the page underneath.
- A ← button at the top goes back to the page you came from, also with Alt+← or the mouse's back
  button. The Back button on the Sample, Reference and song pages does the same now, instead of
  always going to Home.
- Every page stays open once you have opened it, and keeps its choices and how far down you were. The
  lists of songs are still read again each time, so new and deleted songs show up.
- Sample and Reference go quiet when you leave them, as before.
- The text about the app in the installer: made for playing live, not only a splitter.

**How it was checked**
- In the real screens: 22 checks for Settings, ← and Alt+←, on Sample, Reference, History, the song page
  and Project mode, with the page compared before and after.
- The older tests for pause, arrangement, pedal, notes and chords, saving bars, Sample and Reference again: all passed.
- **Not tried yet:** the mouse's back button in the real Windows window.

---

## 3.0.0 · 2026-12-24: sixteen things at once

**Why:** we wrote down everything version 3 could have, sixteen things, and 顾平安 said to build all
of it, look for bugs, and make the installer last. Speed came first: one song, split normally and then
split further, had taken about an hour and a half on the E7440.

**What we found**
- Meta's Demucs weights are really 16-bit numbers stored as 32-bit. Storing them as 16-bit loses
  nothing (every weight came back identical) and halves the model files.
- One plain htdemucs model can do the work of the three fine-tuned ones: 14.7 s instead of 42.6 s
  for 16 s of audio. On the made-up test song it scores 1 to 2.5 dB lower (drums 19.1 against
  21.5 dB); with real stems mixed together, almost the same. So it is a choice, "Quick", and the
  normal split stays the default.
- Drums into parts: LarsNet and the MDX23C drum model may not be used commercially. DrumSep v2
  is MIT. Its kick is good; its snare was weak on the made-up song (2.7 dB). It gives cymbals and
  toms, not hats alone. What it leaves over goes to the toms, so the parts always add up to the
  drums exactly.
- Lead and backing vocals: UVR's karaoke model (KARA 2). Lead 15 to 18 dB, backing 8 to 11 dB on
  made-up backing vocals.
- Stretching each stem on its own let them drift a few ms apart after a tempo or key change. Now
  all stems of a song are stretched with the same cuts, so they stay locked together.
- An installer update doesn't need the models if the PC has the same ones already.

**What changed**
1. **Straight to the cleaner split:** pick Quick, Normal or Cleaner before the split starts.
2. **Quick split:** one model instead of three for drums, bass and the rest.
3. **Pause and continue** a split, also after closing the app or a power cut. Finished blocks are
   kept.
4. **Updates inside the app:** Settings → Updates. It looks only when the button is pressed, sends
   nothing about the user, carries on a download that broke off, checks the file (SHA-256), asks,
   then installs and opens again. A small update leaves out the models the PC already has. The
   installers sit in a separate public place (`little-sound-downloads`); the code stays private.
5. **Sections, arrangement and automation on the song page**, as in Project mode.
6. **Export only the bars you pick.**
7. **Key change on the song page**, kept in the export.
8. **Drums into kick, snare, cymbals and toms**, and
9. **vocals into lead and backing.** Any split-up stem can be put back together.
10. **Notes and chords as MIDI**, and a chord chart as text.
11. **Drag a stem, or all of them, out of the window** into a DAW, at the tempo and key you hear.
12. **Trim any stem, or swap it** for your own recording. The original stays and can be brought back.
13. **Click, count-in and guide stems only in the band's earphones** (🎧 in Project mode): left/right
    on a splitter cable, outputs 3/4 of an audio interface, or a second output with a slider to
    line the two up. If the earphones' output disappears, the click goes silent and the app says so;
    it never jumps to the audience's speakers.
14. **Sample workspace:** finds single hits and different loops in a stem, saves the ones you pick
    as a kit.
15. **Reference workspace:** your song against another, at the same loudness, whole or stem by stem,
    with loudness, tone and width compared in words.
16. **Colour themes**, each with a touch of purple.
- The installer no longer carries Microsoft's full WebView2 (about 130 MB). Windows 11 has it; on
  a PC without it the installer fetches it, which needs internet once.
- Removing the app now also removes its models and engine folders.

**Bugs found on the way, and fixed**
- The song page could go blank when a song's stems changed while it was open. Fixed, and a screen
  that breaks now shows a message with a way back instead of nothing.
- Waveforms had lost their stem's colour since 1.5.0.
- Own recordings in mono came in 3 dB too quiet (songs already imported stay as they are).
- The hit finder counted one deep kick several times and missed quiet hits. Now 27 of 27 known
  hits, within 2 ms.
- "Skip" on the opening screen couldn't be clicked: the studio's name lay over it.
- The build stopped when FFmpeg's "latest" download was missing for a while. It now takes the newest
  one that exists.

**How it was checked**
- Engine, with the real models on a real song: quick and normal split, pausing, both further splits
  (parts add back up to within 0.0002), putting back together, exporting parts, bars, tempo and key.
- Cut off in the middle and started again: the finished stems are identical to an unbroken split.
- Loudness agrees with FFmpeg's meter (-14.47 against -14.5, -11.92 against -11.9 LUFS).
- Earphones: with pretend devices, the click measured silent on the music's side and the music silent
  on the click's side, in all modes.
- Updates: against a test page with dropped connections, a damaged file, a cancel, and no internet.
- Every older test again (pause, count-in, arrangement, export, pedal, notes, own stems, both splits),
  and all new screens in English and 中文, dark and light.
- On a real Windows (GitHub's): the packaged engine runs the new features, the full installer is
  installed, updated with the small one, and removed.
- **Not tried yet:** dragging into a real DAW, a real audio interface or second sound card, the
  update button on a real PC, and the speed of any of it on the E7440.

---

## 2.1.0 · 2026-12-23: the cleaner split, as an add-on

**Why:** the guitar and piano parts still leaked into each other. 顾平安 heard the test clips of
a better model ("Bro this is mad") and chose to have it as an add-on, because nobody has
published a licence for it.

**What we found**
- The model (BS-RoFormer SW, 6 stems) needed 10.4 GB. Most of that was ONNX Runtime holding
  on to old buffers. Without that, and with the attention over time done one frequency band at
  a time, it needs under 4 GB. The scores and figures are under "Still to come" below.
- Blocks that overlap by 10% instead of 50% make it about 1.8 times faster, with nearly the
  same or better scores on four test clips.
- A song could hold only one split, so a better one would have had to replace the old one.

**What changed**
- **Settings → Cleaner splitter (add-on):** load the model file you downloaded. The app checks
  it and keeps its own copy that needs less memory (about 700 MB on disk). The app does not
  include the model, host it or link to it. Needs 8 GB of memory.
- **✨ Cleaner split** on the song page: says roughly how long it will take before it starts,
  shows progress, and can be stopped at any time, even in the middle of a block.
- **Both splits are kept.** Switch between "First split" and "Cleaner split" while the song
  plays. Position, volumes and mutes stay. Playback, waveforms, export, key changes, notes and
  Project mode all follow. Each split has its own notes; the chords belong to the song.
- Either split that is not in use can be deleted to free space, after "Are you sure?".
- Stopping a split from the queue on the Home page now asks "Are you sure?" too.
- Fixed: in Project mode, splitting the instrumental further while the song was open left the
  old instrumental playing; the new parts were only heard after opening the song again.
- Fixed: a chosen button (S, M, chips) was hard to read while the mouse was on it.
- Fixed: after a failed or finished further split, starting it again showed the old result.

**How it was checked**
- With a small stand-in model: 20 checks of the engine (the first split's files stay identical,
  notes and key changes are kept apart, stopping leaves nothing behind) and 11 in the real
  screens, plus 5 in Project mode while playing. The same stand-in now tests every installer.
- With the real model: the whole of 平凡之路 (5:06) took 11 minutes on 4 cloud cores, with a
  peak of 3.7 GB. The stems have the right length and add back up to the song (difference
  about 33 dB below the music, 24 dB at worst). Stopping mid-block took 0.2 s.
- The older playback, arrangement, pedal, notes and export tests were run again: all passed.
- Not tested: the real model on Windows, and its speed on the E7440.

---

## 2.0.0 · 2026-12-23: it shows what it hears

**Why:** 顾平安's idea: click an instrument and see the notes it plays, and the chords of the
song moving with the music. The question was whether it could keep up with a fast lick.

**What we found**
- Playback speed is no problem if the song is listened to once, beforehand. The model is
  Spotify's Basic Pitch (Apache 2.0, 0.2 MB). On 4 cloud cores a 4-minute song took about
  3 s per instrument and 6 s for the chords.
- Accuracy is the limit. Its own settings drop every note shorter than 128 ms, which is
  most of a fast lick. New settings, tuned on 20 real guitar recordings (GuitarSet) and
  just as good on 20 others, find more of the quick notes (all 40: 62 → 79 % in solos,
  65 → 71 % in strummed parts) with slightly fewer wrong ones.
- On all 40 recordings: solos, 93 % of the notes found and 76 % of the shown notes right;
  chords and strumming, 80 % and 82 %. These are clean guitars, and the model was trained
  on part of the same collection. Separated stems will be worse.
- Chords, on the strummed ones (guitar alone, many jazz chords): the right root and
  major/minor 71 % of the time, the exact chord 42 %. The bass stem helps in a full song.

**What changed**
- **♪ on every instrument** except drums, on the song page and in Project mode: a piano
  roll that moves with the music. Sounding notes light up, on the keys too. Shows 2 to 16
  seconds; click to jump there.
- **Chords**: the chord now, the next one and a moving strip. Large in Live mode.
- Both follow the key and tempo you play in, and are spelled to fit the key (Bbm, not A#m).
- Correct it by hand: rename a chord, start a new one at the playhead, join two; move a
  note by a semitone or remove it. "Back to what it heard" undoes all of it, after asking.
- Worked out once per song and kept with it. It can be stopped. Stems are only read.
- Fixed: "Are you sure?" windows opened from inside a card are now centred in the window.

**How it was checked**
- 17 checks in the real screens passed, on both pages, with the stems' checksums the same
  before and after. The test song's chords (Am F C G) were found correctly.
- 40 s each of four real songs: You Are the Reason gave Bb Gm7 Dm Eb F, the end of My
  Heart Will Go On gave Fm Eb C# Eb. Plausible for both, but not checked against a score.
- Two quick corrections in a row could overwrite each other; found in testing and fixed.
- Pedal and playback tests were run again: all passed. Speed on the E7440 not measured.

---

## 1.9.0 · 2026-12-23: foot pedal and MIDI keyboard

**Why:** 顾平安 plays piano while the app runs, so both hands are busy when a loop has to
end or the next song has to start.

**What we found**
- USB pedals come in two kinds. Many page-turner pedals act as a computer keyboard and
  type Page Down or an arrow; others, and MIDI keyboards, send MIDI. Both are needed.
- Pedals can be wired either way round (pressing sends 127 or 0), can bounce, and also
  speak when they are let go.
- Every dialog in a long page was centred on the page, not the window, so it could sit
  too low (seen with this new dialog; the page's opening animation caused it).

**What changed**
- **Pedal / MIDI** button in Project mode: press Learn next to an action, then press the
  pedal or key. Actions: play/pause, go on (Enter), back to start, next, previous, switch
  to the lined-up song, loops on/off, tap tempo. It shows the MIDI devices it finds and
  the last press it heard, so a pedal can be tested there.
- One press does one action. Holding a pedal down, or a worn switch that bounces, counts
  once. Letting go does nothing. The normal keys still work.
- Settings are saved for the whole app and work after a restart. Removing one asks first.
- MIDI access is only requested once you open the dialog or have learned a MIDI pedal.
- Dialogs are centred in the window again.

**How it was checked**
- With a simulated MIDI device in the real app screen: 20 checks passed, including
  learning, a restart, leaving a hold, lining up a song, and bouncing.
- The message reader was tested by itself: normal and reversed pedals, half-pedalling,
  notes, program changes, clock messages.
- Playback and export tests were run again: all passed.
- **Not tested: a real pedal or keyboard, and the Windows permission question.** The
  app's web view should show its own Allow question for MIDI the first time.

---

## 1.8.0 · 2026-12-23: your arrangement as one file

**Why:** an arrangement only existed inside the app. 顾平安 asked to save it as one WAV,
with the drawn automation in it, for singers to practise with or to play anywhere.

**What we found:** rendering it a second time in the engine would have meant copying the
volume, filter and pan rules, and the two could drift apart. Playback already builds
every block from the same few audio nodes, so the export uses those same nodes.

**What changed**
- **⬇ Export** in the Arrangement rack: one file with the blocks in order, repeats, stem
  levels, mutes, solo, and volume, filter and pan lines, at the song's current tempo and
  key. Count-in and metronome are left out.
- Blocks on hold (∞) have no length of their own, so the dialog asks how many times they
  play (×1, ×2, ×4, ×8).
- WAV, AIFF, FLAC, MP3, AAC or OGG, starting from your default format. The dialog shows
  the length and which stems are muted.
- If the mix would go over the maximum and distort, the whole file is turned down, and
  the app says by how much.
- It never writes over an earlier export, it can be cancelled, and music keeps playing.
- Rendered block by block, so memory stays low; a repeated block is rendered once.

**How it was checked**
- A test arrangement (fade, ×2 with a pan sweep and a ducked bass, a hold, a filter) was
  compared with the same thing calculated separately from the stems: the difference is
  -92 dB in every block without a filter, the noise floor of the 16-bit stems.
- The filtered block kept 2 % of its high-frequency energy. Its exact shape was not
  compared; it is the same node as in playback.
- At 120 BPM instead of 102 the file is 24.0 s, as calculated (28.235 s before).
- A 20-minute arrangement came out at exactly 1200 s. Cancelling gives no file.
- The 1.7.0 playback tests were run again: all passed, except the known undo check that
  only fails in the development build. Not measured on the E7440.

---

## 1.7.0 · 2026-12-23: arrangements you can trust on a stage

**Why:** the Sinomart event was cancelled, so there was time to improve instead of
rush. 顾平安 asked for ideas for the arrangement and automation racks, then: "list
everything we are about to do and start." Also: "for the further splitting you should
actually be able to cancel it before it completes."

**What we found: two bugs in 1.6.0** (its entry below says these worked; they did not)
- **Pausing an arrangement lost your place.** The player plans the next block as soon
  as one starts, and pausing remembered the *planned* block. Pause in block 1, press
  Play, and block 2 started, in Design and in Live. The 1.6.0 checks played
  arrangements through but never paused one.
- **Double-clicking an automation point did not remove it.** The lane had captured the
  mouse, so the point never got the double-click. The 1.6.0 test printed the same
  number of points before and after, and that was missed.
- Also: with the racks open, switching to Live hid the strip of blocks; and changing
  loops or automation during a count-in could start the music early.

**What changed (Project mode, Sections)**
- All of the above fixed. What follows a block is now decided just before it ends.
- **Hold (∞)**: the block repeats until you press Enter (or Next), then goes on at the
  next bar line. On the last block, Enter lets the pass finish and the song ends.
- **Repeats (×N)** on a block. The status shows "pass 2 of 3"; Enter leaves early.
  Enter does nothing on a block that plays once, so an extra press does no harm.
- **Several arrangements per song**: Copy, New, rename, delete (asks first). Pick one
  in the rack or on stage. A copy is independent. Switched while playing, the music
  carries on in the same section (1st chorus → 1st chorus). 1.6.0 arrangements open
  as "Full". (1.6.0 itself cannot see arrangements edited in 1.7.0.)
- **Linked automation**: "Link with…" makes blocks share their lines; change one and
  all change. "Make unique" separates one again. "Copy automation from…" still copies once.
- **Shapes** (◢ on each stem): fade in, fade out, silent for the first or last bar, duck.
- **Whole song**: every block side by side. **Shift+drag** draws a straight line,
  across blocks too.
- **Filter** (low-pass, 120 Hz to open, even steps per octave) and **Pan** lines next
  to Volume. A stem without such a line has no filter or panner in its path.
- Points: double- or right-click removes; the value shows while you drag. A vertical
  step is spread over 5 ms so it does not click.
- **Stop splitting**: the instrumental split can be stopped from Project mode and from
  the song page (asks first). The song and its stems stay as they were.

**How it was checked** (in the browser, against the dev engine)
- Blocks 1 · 2 ×2 · 3 ∞ · 4: heard in exactly that order; Enter pressed twice left the
  hold for block 4 only; after the last block it was ready at block 1.
- Pause: Design replays the same block. Live paused on the bar line that ended block 1
  and resumed with block 2; paused after repeat 1 of 2, it resumed with repeat 2.
- Halfway through a fade the volume read 0.468 (expected 0.468) and the filter
  1820 Hz (expected 1820); pan full right read 1.0.
- A fade over two blocks met at the join (0.505 on both sides); one Ctrl+Z removed it
  (checked without React's development double-run, as in the installed app).
- Editing during a count-in left the start time unchanged.
- A real instrumental split stopped in 0.9 s; the checksum of the stems and song files
  was the same before and after.
- Re-run: song queue, Design/Live pause, bar-line pause, zoom, grid lines, loops Off.
- Not measured: how smooth many filter lines at once are on the E7440.

---

## 1.6.0 · 2026-12-22: sections, arrangement and volume automation; tap tempo that carries on

**Why:** 顾平安, two days before the gig: "It's needed." The idea, in their words:
loops-on should ask for a *normal* or an *advanced* loop (the two can't work
together). Advanced loops are sections you name yourself ("I am naming the loop
myself… it works like a normal loop at first, but it's created for the arrangement
rack, which leads to the automation rack"). Sections are listed vertically on the
right and dragged into an arrangement rack (e.g. Intro Body Chorus Chorus Body
Chorus Chorus), as many times as wanted. Under it an automation rack: the stems
listed vertically, the volume drawn horizontally, *per block*, so two choruses can
sound different, or reuse a prepared automation. Click a block, press play, and hear
it while drawing (the FL Studio way). A button hides the waveform and sliders so the
racks fill the screen; the song list stays.

Later the same morning: "sometimes the bpm doesn't really count well… I tap four
times with the song, then it continues tapping itself and changes to that bpm";
"the tap button bulges while hitting T"; "I have to put on the bpm tap first";
tapping "should not change the song… it only changes the counting", and the counting
must stay when you restart the song or go to another one.

**What changed (Project mode)**
- **Loop type** above the timeline: **Off · Loops · Sections**. Loops are the 1.3
  loop chain, unchanged. Sections is the new mode. Each song remembers both, so
  switching back and forth loses nothing. Old sets open exactly as before.
- **Sections**: "+ Add section" (4 bars at the playhead) or drag on the timeline.
  The name box opens for you to type the name (Intro, Body, Chorus… are only
  examples; an unnamed one shows "Section n"). Until anything is in the arrangement,
  sections play like normal loops: repeats, vamp, Enter for next, 1–9 to jump.
- **▦ Arrangement** (button in the transport bar) swaps the waveform, mixer and notes
  for two racks; the song list stays.
  - *Arrangement rack*: blocks in playing order. Drag a section in from the list on
    the right (or press its +) as often as you like; the section stays in the list.
    Drag blocks to reorder, ✕ removes one (asks first, Ctrl+Z brings it back).
  - *Automation rack*: one lane per stem for the selected block, with the stem's
    waveform faintly behind. Click to add a point, drag it, double-click to remove.
    The middle line is 100 % (up to 150 %). Points snap to 16ths (Alt = free).
    Each block has its own lines. "Copy automation from…" copies another block's
    lines (a copy: changing one later doesn't change the other). ↺ Clear asks first.
  - *Play this block only*: Play repeats just the selected block, so you hear the
    automation while you draw. Changes are heard at once while it plays: the drawn
    volume is re-scheduled in place, with no restart and no gap. It switches itself
    off when you leave the racks or go to Live, so it can never trap you on stage.
- **Playing an arrangement**: the blocks play in order, joins land without clicks
  (the same 4 ms edges as loops). The count-in leads into the first block. 1–9 jump
  to a block on the next bar line. In Design, Play goes back to the start of the
  block you're on; in Live it resumes. A strip of blocks shows above the timeline
  (and on stage) with the playing one lit; the status shows e.g. "Chorus (3/7)".
  When the last block ends, playback stops.
- **Tap tempo, now a switch**: press **Tap tempo** to turn it on; only then do **T**
  and the **Tap** pad count (a stray T can't change anything). The pad pulses on
  every hit, from the key or the mouse. Tap 4 or more times *while the song plays*,
  anywhere in the song; when you stop for a moment the song takes that tempo and
  beat by itself, the click is switched on and carries on alone, and Tap tempo
  switches off. **↺ 102** goes back to the count from before. Only the counting
  changes (grid, click, count-in, snapping), never the music's speed. It is saved
  with the song, so restarting it, moving to another song, or closing the app keeps
  it. Tapping while stopped still shows "✓ x BPM" to apply by hand (no beat position).

**How it was checked** (in the browser, against the dev engine)
- Three named sections → arrangement Body · Intro · Body · Chorus · Chorus: blocks
  played 0 → 1 → 2 in order, each 9.41 s (4 bars at 102 BPM), back to back.
- Vocals drawn down to 15 % in a chorus: its gain read 0.15 through the block,
  drums 1.0. Clear while playing → 1.0 within half a second, no restart; Ctrl+Z
  brought the line back.
- Play this block only: the selected block repeated (u went 0.96 → 0.02, same block).
- Copy automation, then edit the copy: the original block kept its points.
- Switching Sections → Loops gives the player its normal loops back and no
  arrangement; back to Sections, the 5 blocks were still there.
- Tap: T with the switch off did nothing. Five taps 0.6 s apart while playing → the
  grid moved to about 98 BPM with the click on; ↺ restored 102 BPM and the old beat.
- Loops Off while a loop plays: it went straight past the loop end (2.9 s).
- Earlier features re-run: song queue and switch, Design/Live pause, bar-line pause,
  zoom, grid lines all as before.

---

## 1.5.1 · 2026-12-22: count-in at the song's real speed; hi-hat, snare or sticks

**Why:** 顾平安 (two days before the gig): "the count-in doesn't sync with the bpm…
You Raise Me Up… it counted too fast." And: "change the sound from a click to a
hi-hat or make it changeable… since we don't have a playback system" (no in-ear
mix: the audience hears the count-in through the speakers).

**What we found**
- The count-in timing itself was exact: measured in the browser at 102 BPM, the
  clicks were 0.588 s apart and the last one fell exactly one beat before the music.
- The problem was the tempo it counts at: for slow ballads (You Raise Me Up is about
  58 BPM) the tempo detector can hear the 8th notes as beats and report double. The
  only tempo control (the BPM box) changes the *playing* speed, so there was no way
  to say "the song is 58, not 116" without slowing the music down.

**What changed**
- Project mode, Design: **½×** and **2×** buttons next to the BPM. They correct the
  detected tempo without touching the music: only the count-in, metronome, bar
  grid and loop snapping follow. After ½× the beat grid is fitted again (at half
  speed only every other old beat is a beat). A changed playing tempo keeps its
  speed (it is scaled along). Saved with the song (never re-measured afterwards).
- **Tap tempo**: press **T** (or Tap) on every beat while the song plays, 4 or more
  times. It shows "✓ 58.0 BPM"; click it to use that tempo *and* where your taps
  fell as the beat (median of the gaps, so one late tap doesn't spoil it; the beat
  position is an average on a circle, so taps just before and just after a beat
  agree).
- **Count-in sound**: Click, Hi-hat, Snare or Sticks (made from noise and tones, no
  samples), for the count-in and the metronome, remembered for every song. Beat 1
  is a little different (half-open hat, fuller snare, higher stick).
- Until updated: on a song counted twice too fast, a count-in of 8 lasts as long as
  4 real beats.
- Tested: ½× on a 102 BPM song → count-in 51 BPM, clicks 1.176 s apart, last click
  one beat before the music; 2× back → 0.588 s; taps every 0.6 s → 98.9 BPM; hi-hat
  count-in plays. Song switching, Design/Live, bar-line pause, zoom and grid lines
  re-tested.

---

## 1.5.0 · 2026-12-21: import your own stems; 8 or 16 grid lines per bar

**Why:** 顾平安: "You should be able to upload your own stems… you choose between
separated tracks or you create your own track. You first name your track, then
import your stems and label them… what if one stem is out of place, shouldn't I be
able to cut it and move it in time?" Also: "add more vertical lines like in FL… a
bar of four beats can be divided further into 8 or 16… you can hide those excess
grid lines." And: "Do not destroy what we have… just make it better."

**What we found / decided**
- A song made from your own stems can look exactly like a split song to the rest of
  the app (same folders, FLAC stems, peaks, a mixdown as the "original" for tempo,
  key and grid). Then Project mode, tempo/key, loops and export work unchanged.
- "Cut and move" in full is a DAW (Studio mode, later). What a live player needs is
  smaller: slide a whole stem earlier or later. Done without losing audio: the first
  move keeps the stem as imported (stems_orig/), every move is made from that copy.
- Auto-align: cross-correlation of where notes start (5 ms steps, via the FFT) between
  the stem and the other stems. It finds a stem exported 0.25 s late exactly when the
  music isn't a strict loop. But music repeats every beat (and every 8th note, with
  hi-hats), so a stem can match almost as well one step off. On the CI test song (a
  perfect loop), drums 0.25 s late gave +0.045 s, "not sure". So: it searches only
  within half a beat, says how sure it is (a second almost-as-good match = unsure),
  and whole-beat moves are left to the beat buttons and your ears.

**What changed**
- Home: **Import my stems**. Name the song, add stem files or a whole folder (up to 32),
  or drop them in. Names are guessed from the file names ("Afrobeat – Kick –
  102BPM.wav" → "Kick"), colours from the instrument (vocals pink, drums orange, bass
  blue, keys, guitar, click/guide grey…). Rename, recolour (click the dot) or remove
  (asks first) before making the song. Different lengths: shorter stems get silence.
- Songs from your own stems show your names and colours everywhere: the song page,
  Project mode's mixer, the download dialogs and the exported file names.
- Song page, own songs only: **⇆ Move in time** on each stem: ⟪ 1 beat, ‹ 10 ms, type
  any ms, 10 ms ›, 1 beat ⟫, ↺ Reset, and ✦ Auto-align (with all other stems or one
  stem you pick) that suggests a move and how sure it is; you press Apply.
  Playback keeps its position and levels after a move.
- Project mode: new **Grid** menu: Like snap (as before) / Beats only / 8 per bar /
  16 per bar (in 4/4; follows beats per bar). 8th lines are a bit stronger than 16th
  lines, and fine lines hide themselves when zoomed out. Snap menu now says "½ beat
  (1/8)" and "¼ beat (1/16)".
- Separated songs are untouched: same stems, labels, colours and controls.
- Tested: engine (create, align, shift, reset, export name), browser (import 5 stems,
  labels guessed, auto-align found −250 ms, Apply, Reset; grid 16 per bar: 8 + 16 lines
  at 2 bars, none at whole song), and again song switching, Design/Live, bar-line
  pause and zoom. CI smoke test now also imports stems and moves one.
- Build: the first 1.5.0 build passed every test but could not store the installer:
  GitHub's Actions storage was full (16 installers of 470–800 MB kept for 90 days).
  From now on each version is published as a **GitHub Release** (repo → Releases,
  e.g. v1.5.0), which has no such limit; the Actions copy is kept 3 days only.

---

## 1.4.5 · 2026-12-21: move songs in the set list, name your loops

**Why:** 顾平安: "I should be able to double press a song and move it forward on a
song list. Also I should be able to name a loop."

**What we found**
- Songs could already be dragged, but dragging is fiddly on a laptop touchpad, and
  nothing showed that it was possible.
- Loops only had numbers. A name such as "Chorus" or "Vamp" is easier to read on
  stage than "Loop 3".

**What changed**
- Double-click a song in the set list: it gets an outline and **▲ ▼ ✓** buttons.
  Move it with the buttons or the ↑ ↓ keys; Enter, Esc or ✓ finishes. Each step
  can be undone (Ctrl+Z). Dragging still works. (Design mode only, so the live
  list can't be changed by accident.)
- Each loop has a name box in the loop list (up to 24 characters). The name shows
  on the loop's lane above the waveform and in the loop status ("Loop 2 · Chorus").
  A whole name is one undo step. Old sets without names still load.
- Tested in the browser: a song moved from 4th to 1st with ↑ ↑ and ▲; a loop named
  "Chorus" showed on its lane and was saved in the set file.

---

## 1.4.4 · 2026-12-20: zooming the waveform is easy to find

**Why:** 顾平安: "Why can't I zoom the audio?"

**What we found**
- In Project mode, zoom only worked with Ctrl + mouse wheel (or a touchpad pinch)
  or the "Whole song / N bars" menu, and nothing on screen said so. The bar menu
  is only filled in when the song has a beat grid.
- React registers wheel listeners as passive, so Ctrl+wheel could not stop the
  window itself from zooming at the same time.

**What changed**
- **− / +** zoom buttons beside the zoom menu (they work with or without a beat
  grid), and the **+ / −** keys. Zoom centres on the playhead.
- The waveform's wheel listener is now non-passive: Ctrl+wheel and touchpad pinch
  zoom only the waveform, around the mouse.
- Tested in the browser at 1366×768: Ctrl+wheel, the + button and the − key all
  zoom and unzoom.

---

## 1.4.3 · 2026-12-20: Live mode pauses on the next bar line

**Why:** asked "should a live pause stop at once or on the next bar line?",
顾平安 chose the bar line: "so whether I come too early or too close it still
ends or pauses well."

**What changed**
- Live mode: Space (or the play button) waits for the next bar line, fades over
  the last 30 ms, and pauses exactly on the bar. The button pulses while it waits.
  Press again before the bar to cancel and keep playing. Play then carries on
  from that bar line.
- Design mode still pauses at once (you're editing, not performing). Songs with no
  beat grid also pause at once.
- Tested in the browser at 102 BPM: presses at 1.66 s and 5.21 s paused at
  2.353 s and 7.059 s, exactly bars 1 and 3 (1.000 and 3.000 bars).

---

## 1.4.2 · 2026-12-20: Design mode and Live mode

**Why:** 顾平安: there should be two kinds of pause. While designing a song (as a
producer would), Play should always start again from the beginning of the loop
being worked on. Only live should Play carry on from where it was paused: "more
smooth, for ease and flow without mistakes."

**What we found / decided**
- Project mode already had two views (Edit view / Stage view). Tying the two pause
  behaviours to them keeps one switch instead of two things to forget at a gig.
- FL Studio's habit is the model: in design, Play returns to where you started.
  Here the "anchor" is the loop the playhead is in, because loops are what you
  work on.

**What changed**
- The view button is now a switch: **✎ Design | ● Live** (设计 | 演出).
- Design: after a pause, Play goes back to the start of the loop you paused in.
  Paused outside every loop: back to where you last pressed Play. If you put the
  playhead somewhere on purpose (click on the ruler, ⏮, a loop number, keys 1–9,
  opening a song), Play starts from there.
- Live (the stage view): Play carries on from the pause, as before.
- Tested in the browser: Design went back to the loop start (0.57 s) after a pause
  at 0.68 s; Live resumed from 2.30 s.

---

## 1.4.1 · 2026-12-20: pick the next song without stopping the music

**Why:** 顾平安: "clicking on a song in project mode should not stop the current
song playing until I click switch to this song." On stage, a click in the set list
must never cut the band off.

**What we found / decided**
- Before, clicking a song (or ← →, or Enter in the search box) stopped playback and
  opened the song at once. Fine at rehearsal, dangerous at a gig.
- While a song plays, a pick now only *lines up* the next song. When nothing is
  playing, a click still opens the song straight away, as before.

**What changed**
- While playing: clicking a song, ← →, or Enter in the search marks it "Up next"
  (dashed highlight in the list). The current song keeps playing.
- An "Up next" bar above the transport, and a button on the song in the list:
  **Switch to this song** (Shift+Enter). Cancel or Esc drops the pick.
- The lined-up song loads in the background right away, so the switch is instant.
  After switching, the new song waits at its start; Space plays it (with count-in).
- In stage view the "Up next" bar takes the place of the usual "Next →" line.
- Tested in the browser: song keeps playing after a click and after ←, Shift+Enter
  switches, a click while stopped opens the song directly.

---

## 1.4.0 · 2026-12-20: songs start on the first beat, count-in into the song, clearer grid

**Why:** 顾平安, after trying 1.3: some songs begin with silence, so playing (and the
count-in) started before the music. The count-in should lead into the song's
first beat, 4 or 8 clicks. Loops were hard to place on a 1-bar grid without seeing
the beats inside each bar. Also: the guitar/piano split (htdemucs_6s) "was
hearable but still a mix of everything": electric piano mixed with piano, the
guitar mostly reverb.

**What we found / decided**
- The detected beat grid only gave the *phase* of the beats (first beat modulo one
  beat), not where the music begins. The stem peaks (6,000 points per song) show
  the first and last real sound; the start is the beat at, or just before, the
  first sound (so a pickup note is kept and silence is cut).
- The weak guitar/piano split is a known limit of htdemucs_6s. The best open model
  found (BS-RoFormer-SW, community, licence unknown) would take roughly 1–2 hours
  per song on the stage laptop. Decision: gig features first; a cleaner splitter
  (and electric piano on its own, if any open model can do it) after the gig.

**What changed**
- **Start and end markers** (⇤ ⇥ on the ruler), found automatically and snapped to
  the beat. Play and ⏮ start at the start marker, the song stops at the end marker,
  and **bar 1 begins at the start**. "Start here" / "End here" set them at the
  playhead; drag the flags to fine-tune; "Auto start/end" goes back to the found ones.
  Silence outside them is shaded.
- **Count-in: Off / 4 / 8 beats**, in the song's tempo. The clicks are placed so the
  last one falls one beat before the music's next beat, also when starting in the
  middle of a song. A big 4 · 3 · 2 · 1 shows on screen.
- **Grid lines through the waveform:** bars strong, beats lighter, and ½ or ¼ lines
  when that snap is chosen, whenever there is room to see them. Beat ticks on the
  ruler too.
- **Zoom presets:** whole song, 32, 16, 8, 4 or 2 bars. When zoomed in, the view
  follows the playhead a page at a time.
- Tested in the browser: a song with 3.3 s of silence opens at 3.28 s (its first
  beat), and the count-in reads 4, 3, 2, 1 at the song's tempo (0.59 s per beat at
  102 BPM) before the music.

## 1.3.1 · 2026-12-20: find any song in a project

**Why:** 顾平安: on stage you may not follow the set order, so you should be able
to search for a song instead of stepping through the list.

**What changed**
- A search box above the song list in Project mode. Ctrl+F (or /) jumps to it,
  typing filters by name, key, BPM or notes, Enter opens the first match, Esc
  clears. The song numbers stay as in the set, and dragging to reorder is paused
  while a search is on.

## 1.3.0 · 2026-12-20: Project mode for playing live

**Why:** 顾平安 is playing piano with a singer for three days at Sinomart from
24 December, and wanted a "karaoke but more advanced" mode: a project holding
up to 50 split songs, switching between them fast, each song with its own tempo,
key and loops (FL Studio keeps everything on one tempo), loops that can chain
("loop in a loop") and stretch a 3-minute song into 15, a snap grid, undo/redo,
and the instrumental split further so the piano can be played live while the
guitar and strings stay. The stage laptop has 8 GB of RAM and only ~10 GB free.

**What we found**
- Disk was the real limit: a 4-minute song took 0.5–0.7 GB (32-bit float WAV
  stems plus 16-bit preview copies), so 50 songs would need ~30 GB.
- No USB foot switch can be had before the gig, so everything must work from the
  laptop keyboard with one hand, and most loops must run by themselves.
- Open models separate guitar and piano well (htdemucs_6s); strings and pads have
  no good open model yet.
- The Windows FFmpeg build is LGPL, without Rubber Band, so a key change is done as
  "play faster by p, then slow the tempo back by 1/p" (asetrate + atempo).
  Checked: a 440 Hz tone up 3 semitones reads 523.2 Hz (expected 523.25).

**What we tried for the loops:** first, each loop decided its next step as soon as
it was scheduled. Testing showed the pass counter running ahead and a cue during
the first pass only counting on the second. Now the step after a pass is decided
just before the pass ends (within 0.25 s), so Enter during a pass leaves at the end
of that same pass.

**What changed**
- **Project mode** (new tab, 项目模式): sets of up to 50 songs, song list on the
  right (drag to reorder), click a song to open it. The next song is loaded in the
  background, so → plays on almost at once.
- **Per song:** tempo (the FL-style box), key ±12 semitones, beats per bar, snap
  (bar, beat, 1/2, 1/4, off), metronome, one-bar count-in, stem mute/solo/volume,
  notes. Saved automatically.
- **Loops:** drag on the bar ruler to make one; drag to move, drag the edges to
  resize, each with its own colour and number. They play in number order: a loop
  repeats its number of plays, then playback jumps to the next loop wherever it is
  in the song; after the last loop the song plays on. Loop types: plays × N,
  **until cue** (vamp: repeats until Enter), **fade-out** (repeats while fading out
  over N seconds, then stops). Jumps are sample-accurate with 4 ms crossfades. Loops
  on/off (L) plays the song straight.
- **Keys:** Space play/pause, Enter leave the loop, 1–9 jump to that loop on the
  next bar line, ← → previous/next song, Ctrl+Z / Ctrl+Y undo/redo.
- **Stage view:** big text, next song shown, no editing controls.
- **Prepare all:** makes every tempo/key-changed copy before the show. Up to three
  versions per song are kept.
- **Split the instrumental** (⑂ on the song page and in Project mode): guitar, piano
  and keys & other, which add back up exactly to the instrumental. Took 80 s for a
  4-minute song in the cloud test machine.
- **Storage:** stems are now FLAC, 16-bit by default (Settings → Stem storage, 24-bit
  for studio use). Songs split before 1.3 are converted on first launch: the test
  song went from 673 MB to 246 MB with the original kept, its stems alone from
  ~500 MB to 61 MB. Stems louder than full scale are stored turned down, with the
  gain saved, so nothing clips.
- Exports can change the key too.
- From the V2 list: every delete asks "Are you sure?" with a "This can't be undone"
  warning (removing a song from the queue used to ask nothing); home line is now
  "Let's cook" / 开整！; About no longer says "No account, no uploads".

## 1.2.0 · 2026-12-19: cleaner instrumental, High quality on 4 GB PCs, metronome and tempo

**Why:** after 1.1.0 the instrumental still had "the whole song" in it, with the
drums, bass and vocals quietly underneath. Also asked for: High quality on the
4 GB desktop, and an FL Studio-style metronome and BPM control that changes the
tempo before export.

**What we found:** the instrumental was computed as *mix − vocals − drums − bass*.
Because the Fourier transform is linear, that equals
*other + (vocals error) + (drums error) + (bass error)*: every mistake the other
three models made ended up in the instrumental.

**What changed**
- The instrumental now comes from Demucs' own "other" model (htdemucs_ft), run on
  the mix without vocals. Trade-off: the four stems no longer add back up to
  exactly the original song.
- Memory: the transformer attention is exported one head at a time (each matrix
  220 MB → 27 MB), the weights are stored in side files that ONNX Runtime maps
  into memory, and weight pre-packing is off. PCs with less than 6 GB of RAM run
  one model at a time: peak memory is ~1.7 GB instead of ~2.5 GB, with the same
  output, but Listen now appears later. Automatic now uses High quality on every PC.
- Metronome button and an FL-style orange BPM display on the song page: drag or
  scroll to change the tempo, hold Shift for 0.1 BPM steps, double-click to type,
  ↺ to reset.
- Tempo changes keep the pitch (FFmpeg `atempo`), for both playback and export.
  File names carry the new BPM.
- Better tempo detection: a beat-comb score stops syncopated songs locking onto
  2/3 of the tempo. "Rather Be" is now read as 121 BPM, where it was 80.7. Songs
  split before this are measured again, from their drums stem, when opened. The
  metronome lines up with a first-beat estimate taken from the drums.
- Build: retries the FFmpeg download, which is briefly missing during the
  host's daily rebuild.

## 1.1.1 · 2026-12-19: engine start fix

**Why:** on the 4 GB desktop, the first launch showed "The separation engine is
not running. TypeError: Failed to fetch". Closing and reopening the app fixed it.

**Cause:** the engine announced its port before it was listening. On a slow or busy
PC (first launch, antivirus scanning the new files), the app's first request
was refused.

**What changed:** the engine listens before it announces the port. The app keeps
retrying for a minute. If the engine does stop, the app shows its real error lines
and a ↻ Try again button that restarts it.

## 1.1.0 · 2026-12-19: High-quality separation chain

**Why:** tested on a dance-and-orchestra song (Clean Bandit, "Rather Be"). The
stems weren't clean: sounds overlapped between them.

**What we tried:** on the same song, we compared the original models with newer
ones (Kim Vocal 2, UVR Voc FT, MDX23C, BS-RoFormer, Mel-RoFormer), measuring how
much each pair of stems shared the same time-frequency cells. The drums model
(KUIELab, 7.0 dB SDR) shared the most with the instrumental. RoFormer models were
cleaner for vocals but 6 to 15 times slower on a CPU and up to 870 MB each.

**What changed**
- New default chain: Kim Vocal 2 takes the vocals out first. Then Meta's
  htdemucs_ft drums and bass models run on what's left. Published scores: drums
  7.0 → 10.0 dB, bass 10.4 → 12.0 dB, vocals 9.6 → 10.2 dB.
- The Demucs models are converted to ONNX at build time
  (`scripts/export_demucs_onnx.py`), with the STFT done in NumPy, so the app
  still needs no PyTorch. The build checks the converted models against the
  originals.
- Settings: Automatic / High quality / Fast. Fast is the old chain.

## 1.0.4 · 2026-12-19: playback never stops on its own

**Why:** playback stopped when switching to Settings or other screens.

**What changed:** the song page stays alive in the background, and a mini player
bar (play/pause, position, Open) shows on every other screen. Playback stops only
when you pause, open another song or delete it.

## 1.0.3 · 2026-12-19: listen while it splits

**Why:** splitting took long enough to put people off. The goal was the same
quality, but less waiting.

**What changed:** the song is split from the start in blocks of about 11 seconds.
A ▶ Listen now button appears after the first block, and stems play while the
rest finishes. Solo, mute, volume and pan work during the split. When the split
is done, switching to the finished stems keeps your place, your mix and the
playback. A 4-minute song was playable after ~9 seconds in testing.

## 1.0.2 · 2026-12-19: run on 4 GB PCs

**Why:** on a second PC (i3-10100T, 4 GB RAM) a split took 14 minutes to reach
30%, then failed with "Unable to allocate 32.0 MiB".

**What we measured:** peak memory was 13.6 GB. ONNX Runtime's memory arena kept
growing. With the arena off and each model unloaded after use, peak memory fell to
1.6 GB, for under 10% more time.

**What changed:** the low-memory settings above. Automatic now means an NVIDIA GPU
if there is one, otherwise the CPU: built-in Intel graphics through DirectML were
slower than the CPU.

## 1.0.1 · 2026-12-18: CPU fallback and Try again

**Why:** on the laptop's Intel HD graphics, a split crashed with a DirectML "GPU
will not respond" error. Also asked for: a way to retry a failed split.

**What changed:** if the GPU fails, the split restarts on the CPU automatically,
and the app remembers to use the CPU from then on. ↻ Try again was added to the
queue and to History. The FFmpeg build switched to the smaller LGPL shared
libraries.

(Install note: the first install failed with "error writing to file
ffmpeg\ffprobe.exe" because drive C: was full. That's not a bug; freeing space
fixed it.)

## 1.0.0 · 2026-12-18: first version

What the first plan asked for ([what it looked like](docs/pictures/version-1/screenshots.jpg)):
- Splash screen: the waveform turns into "Music is sound, woven into delight." /
  「音乐，是悦耳之声的交织。」, then an English / 中文 choice.
- Upload with a batch queue. Split into Vocals, Drums, Bass and Instrumental.
- Stem cards with waveform, solo, mute, volume and pan.
- Downloads in WAV, AIFF, FLAC, MP3, AAC and OGG. Download all as a folder or a ZIP.
  File names follow `Song – Stem – BPM – Key`.
- History and Settings, a purple theme, and English and Chinese throughout.
- Built with Tauri 2 + React, plus a local Python engine (FastAPI on 127.0.0.1 with
  a per-launch token) running the KUIELab MDX-Net models through ONNX Runtime.
- The Windows installer is built by GitHub Actions on every push to `main`.

**How it was checked** (moved here from the README of that time)
- Engine end to end: import (WAV, MP3, MP4 video), BPM/key, split, progress and time left,
  cancel mid-split, export to WAV 24-bit, AIFF 32-bit float, FLAC 24-bit at 48 kHz, MP3 320,
  ZIP with Chinese file names, storage meter. Also as the packaged PyInstaller engine.
- On the synthetic song: drums came out at 10.4 dB SDR and bass at 9.7 dB, BPM 102 and
  key Am were detected correctly. The synthetic "voice" is not a real singer, so vocals
  could not be measured; that needs a real song.
- Interface in Chrome and in the real Tauri window: splash, 中文 morph into 小音, language
  toggle, upload, queue, mixer with solo/mute/volume/pan/zoom, both download dialogs,
  history, settings.
- Speed here: about 0.7 s of work per second of audio on 4 CPU cores. A GPU through
  DirectML should be several times faster; this has not been measured yet.
- Windows: the installer is built and the packaged engine is smoke-tested on every push
  (GitHub Actions, windows-latest). It has been installed on a real Windows 11 laptop, where
  DirectML failed on Intel HD graphics; the engine now falls back to the CPU on its own.

---

### Still to come

**Left from the first plans**
- Studio mode (slowest, cleanest).
- Hats and cymbals as separate parts, if a licensed model appears.
- Real-song quality scores, so improvements are measured.
- A cleaner guitar/piano splitter that can be included, and electric piano (EP) and strings as their own parts, if a licensed open model appears. (2.1.0 has the add-on.)
  - **Tested 2026-12-23, in 2.1.0 as an add-on: BS-RoFormer SW**, 6 stems, ONNX port `koidn/bs-roformer-sw-onnx`, against the 1.7.0 chain with its shipped models.
    - 10 clips of 13.35 s from Slakh2100 (computer-made music, true stems known; the model may have been trained on it). Median SDR, 1.7.0 → SW: piano 4.3 → 15.1 dB, guitar 4.0 → 13.1, bass 10.8 → 17.5, drums 13.2 → 18.5. EP reaching the piano stem 68% → 96%; EP leaking into guitar 12% → 2%; strings leaking into guitar and piano 28–55% → 4–6%. One clip (Track02000) got worse: guitar 1.9 → 0.0 dB, most of it in "other".
    - Real songs (40 s each of 平凡之路, My Heart Will Go On, You Are the Reason, Rather Be): before/after clips made for listening; no true stems, so no scores.
    - Speed on 4 cloud cores: 171–251 s per 40 s of music, against 74–89 s for the whole 1.7.0 chain (about 2.5× slower).
    - Memory: about 10 GB peak, whatever ONNX Runtime options were tried (arena off, no prepacking, basic optimisation). Too much for an 8 GB laptop, so the attention has to be cut into smaller pieces first.
    - **Memory solved (2026-12-23, later the same day):** 10.4 → 2.8 GB peak for one 13.35 s block, about the same speed (33 → 35 s). What held it was ONNX Runtime's memory reuse planner (`enable_mem_reuse`, on by default), not only the attention: only about 1 GB is needed at once besides the model. Switching the planner off gives 4.4 GB; also running the time attention one band at a time (`scripts/research/split_time_attention.py scan`) gives 2.8 GB. That rewrite's output was identical to the original's on a real block. Longer songs also hold the audio itself (4.4 GB peak in the 40 s test script).
    - **Faster way of running it:** blocks overlapping by at least 10% instead of 50%. 92–105 s against 180–198 s for 30 s of music (about 1.8× faster). On 4 Slakh clips the scores were the same or better, except piano -0.4 dB on one and drums -0.8 dB on another. Four clips only.
    - **Licence checked:** no one who republishes the weights has found a licence, and the original upload is gone. The MIT-tagged 8-stem XLANCE-MSR checkpoints were fine-tuned from the same weights, so they don't settle it. No licensed guitar/piano model of this quality was found. So it is not put in an installer.
    - Not measured: the E7440's speed with it.
    - No strings stem: strings go to "other". No licence is stated by the model's author, so it is for private testing until that is settled.
- **Own stems, next steps:** add the full song as a reference so auto-align can match each stem against the mix it came from. Full cut/splice editing belongs in Studio mode.
