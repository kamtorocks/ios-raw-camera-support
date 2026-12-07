# Apple iOS & iPadOS RAW Camera Support Dataset & Header Inspector

Structured JSON dataset of **829 camera models** across Apple's official iOS / iPadOS **18**, **26**, and **27** RAW compatibility lists (including shooting-mode restrictions such as *Uncompressed RAW only*, *Lossless compressed RAW only*, and *Excludes High Res Shot*), plus a zero-dependency JavaScript RAW file header detector.

- **Interactive Browser RAW File & Camera Checker (zero upload):** https://gradephoto.app/check-raw/
- **Apple ProRAW Editing Guide:** https://gradephoto.app/tutorials/edit-iphone-proraw/
- **Grade Photo for iPhone & iPad:** https://gradephoto.app/

## Brand Compatibility Guides (iOS / iPadOS 18, 26 & 27)

| Brand | RAW Extensions | Supported Models (iOS 27) | Interactive Table |
|---|---|---|---|
| Canon | `.CR3`, `.CR2` | 169 | [Canon CR3 / CR2 on iPhone & iPad](https://gradephoto.app/check-raw/canon-cr3/) |
| Panasonic LUMIX | `.RW2` | 152 | [Panasonic RW2 on iPhone & iPad](https://gradephoto.app/check-raw/panasonic-rw2/) |
| Sony | `.ARW` | 111 | [Sony ARW on iPhone & iPad](https://gradephoto.app/check-raw/sony-arw/) |
| Nikon | `.NEF` | 97 | [Nikon NEF on iPhone & iPad](https://gradephoto.app/check-raw/nikon-nef/) |
| FUJIFILM | `.RAF` | 74 | [Fujifilm RAF on iPhone & iPad](https://gradephoto.app/check-raw/fujifilm-raf/) |
| Olympus / OM System | `.ORF` | 64 | [Olympus & OM System ORF on iPhone & iPad](https://gradephoto.app/check-raw/olympus-om-system-orf/) |
| Leica | `.DNG`, `.RWL` | 57 | [Leica DNG / RWL on iPhone & iPad](https://gradephoto.app/check-raw/leica-dng/) |
| Ricoh GR | `.DNG` | 3 (+ standard DNG) | [Ricoh GR DNG on iPhone & iPad](https://gradephoto.app/check-raw/ricoh-gr-dng/) |

## Files

- `data/raw-cameras.json` — Normalized camera support lists keyed by iOS / iPadOS version (`18`, `26`, `27`), parsed from Apple Support articles ([120534](https://support.apple.com/en-us/120534), [122870](https://support.apple.com/en-us/122870), [127493](https://support.apple.com/en-us/127493)).
- `src/raw-inspector.js` — Zero-dependency ES module that reads only the file header (never loads full multi-megabyte RAW files into memory) to detect DNG/ProRAW, CR3, CR2, RAF, NEF, ARW, ORF, RW2, JPEG, HEIC, PNG, TIFF and extract camera make/model tags.

```js
import { inspectPhoto, findCameras } from "./src/raw-inspector.js";

const result = await inspectPhoto(file);
// { kind: "raw", format: "CR3", camera: "Canon EOS R5", model: "Canon EOS R5" }
```

## License

MIT License. See `LICENSE`.
