<p align="center"><img src="assets/app-icon.png" width="96" alt="小音 Little Sound logo"></p>

<h1 align="center">小音 Little Sound</h1>

<p align="center"><i>Music is sound, woven into delight.</i></p>

<p align="center">English · <a href="README.zh.md">中文</a></p>

Little Sound is a place to work with songs. You can open one up, hear what each instrument is doing,
rearrange it, sample it, learn its notes and chords, and play it live with a whole set of others.

It started as a splitter, and that is still the first step: give it an audio file and it gives you back
the vocals, the drums, the bass and the instrumental as separate tracks, called *stems*. If you already
have stems of your own, you can skip that and start from them.

It runs on your own Windows PC. Your music is never uploaded and you don't need an account. After
installing, it works without internet.

![A song with its drums split into kick, snare, hats and toms](docs/pictures/song.jpg)

## Get started

1. Download the file ending in `_setup.exe` from the [downloads page](https://github.com/pinganrufeng/little-sound-downloads/releases/latest) and run it.
   You need about 2 GB free on C:. If Windows shows a blue warning, click **More info**, then **Run anyway**. The app isn't signed yet.
2. Open 小音 and drop a song on the Home page.
3. Choose **Quick**, **Normal** or **Cleaner**, then start. With Quick and Normal you can listen while it is still working.
4. Solo, mute and mix the stems. When you like what you hear, press **Download**.

Splitting is heavy work, so a laptop without a graphics card needs patience. You can pause, close the
app, and continue later.

## What you can do with it

**Take a song apart**
- Split most audio files, and the sound of MP4, MOV and MKV videos, one at a time or as a list
- Split further: drums into kick, snare, hats and toms, vocals into lead and backing, the instrumental into guitar, piano and the rest
- Bring your own stems instead, if you already have them

**Change it**
- Change the tempo without changing the key, or the key without changing the tempo
- Name the sections of a song, put them in a new order, and draw how loud each stem should be
- Trim a stem, or replace it with your own recording. The original is always kept

**Learn from it**
- See the notes an instrument plays and the chords of the song, moving with the music
- Compare your mix with a song you admire, at the same loudness

**Take it with you**
- Download stems as WAV, AIFF, FLAC, MP3, AAC or OGG, the whole song or only some bars
- Drag stems straight into your DAW
- Save notes as MIDI, chords as a text chart, and drum hits as a sample kit

**Play it live**
- Put up to 50 songs in a set, each with its own tempo, key, loops and mix
- Control it from the keyboard, a foot pedal or a MIDI keyboard
- Send the click and guide tracks only to the band's earphones

![Project mode, with a set of songs on the right and the sections of one song in colour](docs/pictures/project-mode.jpg)

## Good to know

- No splitter is perfect. A little of one instrument can still be heard in another, most often between guitar, piano and strings.
- Notes and chords are the app's best guess. Check them before you play from them, above all in fast parts.
- **Cleaner** gives better guitar and piano, but it needs a model file you find and load yourself, and 8 GB of memory. The file has no published licence, so it is not part of the app.
- Dragging into a DAW, pedals and earphone outputs have been tested with simulated devices, not with real gear yet.

## Read more

- [Version history](CHANGELOG.md): what changed in each version, and why
- [How it is built](docs/DEVELOPING.md): for working on the code
- [Licences](LICENSES.md): the models and tools inside, and who made them
- [Project mode: the first idea](docs/project-mode-first-idea.md): the notes it all started from

Made by **Pinganrufeng Studios**.
