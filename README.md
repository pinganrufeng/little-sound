<p align="center"><img src="assets/app-icon.png" width="96" alt="小音 Little Sound logo"></p>

<h1 align="center">小音 Little Sound</h1>

<p align="center"><i>Music is sound, woven into delight.</i></p>

<p align="center">English · <a href="README.zh.md">中文</a></p>

Little Sound is for playing songs live when you don't have the whole band. Put your songs in a set, mute
the part you play or sing yourself, and let the rest of the song play with you.

The idea came from a real problem with playing live. Every song needs its own tempo and key, a singer may want
one more chorus, and your hands are busy playing. So each song keeps its own settings, a loop can go on
until you say so, and the next song is lined up while the current one is still playing.

To get there, the app first takes each song apart into vocals, drums, bass and more. That makes it just
as useful at home, for learning a song, rearranging it or sampling it.

It runs on your own Windows PC. Your music is never uploaded and you don't need an account. After
installing, it works without internet. It only goes online when you ask for an update or a tutorial.

![Live mode: the stage, the song written out in words, the lyrics, and the set on the right](docs/pictures/live.jpg)

## Get started

1. Download the file ending in `_setup.exe` from the [downloads page](https://github.com/pinganrufeng/little-sound-downloads/releases/latest) and run it.
   You need about 2 GB free on C:. If Windows shows a blue warning, click **More info**, then **Run anyway**. The app isn't signed yet.
2. Open 小音 and drop a song on the Home page.
3. Choose **Quick**, **Normal** or **Cleaner**, then start. With Quick and Normal you can listen while it is still working.
4. Solo, mute and mix the parts, called *stems*. When you like what you hear, press **Download**.
5. To play live, open **Project mode**, make a set and add your songs. Set each one up in **Design**, and switch to **Live** on stage.

Prefer to watch? There are [14 short tutorials](https://github.com/pinganrufeng/little-sound-downloads/releases/tag/tutorials), also in the app under **Settings → Watch the tutorials**.

Splitting is heavy work, so a laptop without a graphics card needs patience. You can pause, close the
app, and continue later.

## What you can do with it

**Play it live**
- Put up to 50 songs in a set, each with its own tempo, key, loops and mix
- Mute the instrument you play, and see the chords in large letters
- Read the lyrics in large letters, line by line, and the song's order in words: "Intro · Verse twice · Coda"
- Repeat a part until you are ready to go on, then land on the next bar in time
- Control it from the keyboard, a foot pedal or a MIDI keyboard
- Share the stage with the singer's and the band's tablets and phones. They follow the song and send requests, and you decide at the laptop
- Use the Android app on stage: the screen stays on, and the singer hears the click with the phone in a pocket
- Save a whole set as one file, as a backup or to open on another PC
- Send the click and guide tracks only to the band's earphones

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

![A song with its drums split into kick, snare, hats and toms](docs/pictures/song.jpg)

## Good to know

- No splitter is perfect. A little of one instrument can still be heard in another, most often between guitar, piano and strings.
- Notes and chords are the app's best guess. Check them before you play from them, above all in fast parts.
- **Cleaner** gives better guitar and piano, but it needs a model file you find and load yourself, and 8 GB of memory. The file has no published licence, so it is not part of the app.
- Dragging into a DAW, pedals, earphone outputs and the Android app have been tested with simulated devices, not with real gear yet. Rehearse with your own setup before a show.

## Tell us

Something is broken, or you have an idea? Open **Settings** and press **Send feedback**. It starts an email to
[pinganrufengstudios@gmail.com](mailto:pinganrufengstudios@gmail.com), and you send it yourself.

## Read more

- [Version history](CHANGELOG.md): what changed in each version, and why
- [How it is built](docs/DEVELOPING.md): for working on the code
- [Other people's licences](LICENSES.md): the models and tools inside, and who made them
- [Project mode: the first idea](docs/project-mode-first-idea.md): the notes it all started from

## Licence

The code of 小音 is free to use, change and share under the [MIT licence](LICENSE). The splitting models, FFmpeg and the
music in the videos belong to their makers and keep [their own terms](LICENSES.md).

Made by **Pinganrufeng Studios**.
