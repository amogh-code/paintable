# Paintable

Turn any picture into a numbered sheet you can trace and paint, matched to the paints you own. Or into a stencil: a few clean, even lines to draw over.

**Try it: https://amogh-code.github.io/paintable/**

![Girl with a Pearl Earring, half painted](shots/hero.jpg)

1. Choose a picture: a face, a pet, flowers, a simple drawing.
2. Show it your paints: a photo, their names, or a ready set.
3. Trace it: print at real size, trace off a glowing screen, or look through the phone's camera.
4. Fill in the numbers. Each one is a paint or a recipe.

## Just the lines

Choose **Make a stencil** and a photo becomes line art. It finds the people, leaves out what is behind them, keeps what they hold, and draws hair, glasses and eyes from close up. Slide for more or less detail, rub out what you don't want, then print it at real size, trace off the screen, look through the camera, or save it as SVG.

![An astronaut, half photo and half stencil](shots/stencil.jpg)

Pictures never leave the device.

## Run it

No build step. Serve the folder with any web server, for example `python3 -m http.server`, and open it. The first stencil fetches about 40 MB of drawing tools and keeps them on the device.

- `js/engine.js`: the tracer, in a worker. Calm, choose colours, cut shapes, walk borders, place numbers.
- `js/paints.js`: paint list and the reader that finds paints in a photo.
- `js/faces.js`: finds faces and makes the map of where shapes should be finer.
- `js/stencil.js`: the stencil. Finds the people, asks for a pencil drawing of the picture and of each head, and shows the lines.
- `js/stencil-worker.js`: runs the pencil on the graphics chip, or on the processor where there is none.
- `js/lines.js`: turns the pencil drawing into long, steady lines and decides which ones matter.
- `sw.js`: lets the browser use all processor cores for the pencil.
- `js/sheet.js`, `js/pen.js`, `js/pdf.js`: drawing, SVG and real-size PDF.
- `js/viewer.js`: pan, pinch and paint. `js/studio.js`: the tool. `js/start.js`: the first page.

## Credits

Built by Amogh Sai Krishnan. [All my cool projects](https://amogh-code.github.io/)

Paint mixing data: [spectral.js](https://github.com/rvanwijnen/spectral.js) (MIT). Finding faces and people: [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0). Stencil pencil: [Informative Drawings](https://github.com/carolineec/informative-drawings) by Chan, Durand and Isola (MIT). Finding the main thing in a picture without people: [U²-Net](https://github.com/xuebinqin/U-2-Net) (Apache 2.0). Running both: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT). Fonts: Shrikhand and Anek Latin (OFL). Pictures: Vermeer, public domain; Van Gogh's Irises, The Met open access; Chelsea the cat by Stéfan van der Walt, CC0; Buzz Aldrin on the Moon, NASA, public domain.
