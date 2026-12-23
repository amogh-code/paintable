# Paintable

Turn any picture into a numbered sheet you can trace and paint, matched to the paints you own.

**Try it: https://amogh-code.github.io/paintable/**

![Girl with a Pearl Earring, half painted](shots/hero.jpg)

1. Choose a picture: a face, a pet, flowers, a simple drawing.
2. Show it your paints: a photo, their names, or a ready set.
3. Trace it: print at real size, trace off a glowing screen, or look through the phone's camera.
4. Fill in the numbers. Each one is a paint or a recipe.

Pictures never leave the device.

## Run it

No build step. Serve the folder with any web server, for example `python3 -m http.server`, and open it.

- `js/engine.js`: the tracer, in a worker. Calm, choose colours, cut shapes, walk borders, place numbers.
- `js/paints.js`: paint list and the reader that finds paints in a photo.
- `js/faces.js`: finds faces and makes the map of where shapes should be finer.
- `js/sheet.js`, `js/pdf.js`: drawing, SVG and real-size PDF.
- `js/viewer.js`: pan, pinch and paint. `js/studio.js`: the tool. `js/start.js`: the first page.

## Credits

Built by Amogh Sai Krishnan. [All my cool projects](https://amogh-code.github.io/)

Paint mixing data: [spectral.js](https://github.com/rvanwijnen/spectral.js) (MIT). Face finding: [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0). Fonts: Shrikhand and Anek Latin (OFL). Pictures: Vermeer, public domain; Van Gogh's Irises, The Met open access; Chelsea the cat by Stéfan van der Walt, CC0.
