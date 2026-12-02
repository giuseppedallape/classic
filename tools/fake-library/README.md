# Libreria musicale finta

Genera una piccola libreria (~33 MB, ~20 s) di file audio veri ma "muti", con metadati realistici, per testare lo scanner, l'analisi FFprobe, la deduplicazione, il matching file ↔ tracce e l'import.

```bash
node tools/fake-library/generate.mjs              # genera in tools/fake-library/out/
node tools/fake-library/generate.mjs --out /tmp/lib --jobs 8
node tools/fake-library/generate.mjs --only vivaldi-untagged,bach-goldberg-cue   # senza extra
```

Requisiti: Node ≥ 20, `ffmpeg` (con libmp3lame e libvorbis), `metaflac`. Nessuna dipendenza npm.
L'output non va versionato (`out/` è in `.gitignore`): si rigenera da `manifest.json`.
Lo script cancella e ricrea la cartella di output, ma si rifiuta di farlo se non è vuota e non contiene un `_index.json` generato da lui.

## Come sono fatti i file

- Ogni traccia è **1 s di tono sinusoidale** a una frequenza univoca seguito da **silenzio** fino alla durata dichiarata. Così le durate sono realistiche, i file sono piccoli e l'audio di ogni traccia è diverso (`audio_hash` distinti).
- Nel file continuo delle Goldberg ogni traccia del cue inizia col suo tono: gli offset `start_ms` si possono verificare anche sul segnale.
- **Compositori e composizioni sono reali; interpreti, etichette, barcode e MBID sono inventati.** Gli MBID finti iniziano con `fa4e` e non esistono su MusicBrainz. Lo stesso `MUSICBRAINZ_WORKID` è usato per la stessa work in release diverse.

## File di riferimento

- `manifest.json` — fonte di verità: works attese (con parti, personaggi, numeri di catalogo), release, tracce, tag e mapping atteso traccia → work/parti (`expect`).
- `out/_index.json` — generato: per ogni traccia percorso, formato, durata, offset (per il cue), tag scritti, `expect` e `sha256`. È l'oracolo per i test: lo scanner deve ritrovare questi dati.

## Scenari coperti

| Release / extra             | Cosa mette alla prova                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `beethoven-sym-flac`        | Caso ideale: FLAC 16/44.1, tag Picard completi con MBID, copertina incorporata, due works in una release                                         |
| `beethoven-sym-mp3-partial` | Stessa release (stessi MBID) in MP3, solo le tracce 1–4: più file per la stessa traccia, rip incompleto, tag ID3 (`TPE3`, `TXXX`)                |
| `verdi-traviata-live`       | 2 dischi, FLAC 24/96, live con data, `PERFORMER`/`ENSEMBLE` ripetuti, accenti nei nomi file; tracce che coprono recitativo + aria                |
| `bach-goldberg-cue`         | Un solo FLAC continuo + cue sheet da 32 tracce (`file_track_links` con `start_ms`/`end_ms`), oltre 60 minuti                                     |
| `mozart-compilation-messy`  | MP3 con tag disordinati: titoli popolari inglesi, `K.` invece di `KV`, numeri traccia mancanti, nomi file irregolari                             |
| `vivaldi-untagged`          | Nessun tag, file `01.flac`…: riconoscibile solo da durate e posizioni; quattro works in una release                                              |
| `piano-op27-alac`           | ALAC `.m4a`: collisione Chopin op. 27 / Beethoven op. 27 n. 2, titolo popolare "Moonlight", stessa pianista delle Goldberg, solo MBID di release |
| `schubert-lieder-ogg`       | Ogg Vorbis mono 22.05 kHz; il baritono è lo stesso agente che canta Germont nella Traviata                                                       |
| extra `copy`                | Copia identica: stesso `sha256` → seconda `file_location`, non un nuovo `media_file`                                                             |
| extra `retag`               | Stesso audio, tag diversi: `sha256` diverso, `audio_hash` uguale → probabile duplicato                                                           |
| extra `truncate`            | FLAC troncato a metà                                                                                                                             |
| extra `random`, `empty`     | Byte casuali con estensione `.flac`; file vuoto `.mp3`                                                                                           |
| extra `text`                | `note.txt`, `rip.log`, `.DS_Store`: file non audio da ignorare                                                                                   |

## Comportamenti di ffprobe scoperti con questi file

Verificati con ffmpeg 9.0.1; la regola che ne deriva è in `docs/SPEC.md` §5.2.

- `Rotti/non-audio.flac` (byte casuali): ffprobe **esce con 0** e riporta uno stream `flac` perché si fida dell'estensione; la durata è `N/A` e la decodifica non produce pacchetti.
- `Rotti/troncato.flac`: ffprobe riporta la durata piena dello STREAMINFO (200 s); la decodifica **non dà errori** ma produce solo ~70 s. Si scopre confrontando la durata decodificata con quella dichiarata.
- Ogg Vorbis: i tag sono in `streams[].tags`, non in `format.tags`.
- MP3 scritti da ffmpeg: `CONDUCTOR` va in `TPE3` (ffprobe lo chiama `performer`), `LABEL` in `TPUB` (`publisher`), il resto in `TXXX`.
- M4A: i tag non standard sono scritti come chiavi `mdta` (non `----:com.apple.iTunes:`, come fa Picard); ffprobe li legge comunque.

## Aggiungere uno scenario

Aggiungi una release o un extra in `manifest.json` con un campo `scenario` che spiega cosa mette alla prova, e un `expect` per ogni traccia. Campi utili delle release: `codec` (`flac`, `mp3`, `alac`, `vorbis`), `sample_rate`, `bit_depth`, `channels`, `filename` (`{disc}`, `{track:02}`, `{title}`), `auto_tags: false` per scrivere solo i tag della traccia, `fake_mbids` (`true` o `"release-only"`), `cover`, `single_file` con `cue`, `copy_tracks_from`.
