# Booboink

An experiment in jiggle physics for the browser. Shake or tilt your phone,
drag with the mouse, or use two fingers to move the two sides independently.
The fictional adult model wears a bikini. **Turn around** switches between
the front and the rear view, and `?booty` in the address opens on the rear.

[Try Booboink](https://boobo.ink) | [Follow on X](https://x.com/slimecodex)

A jiggle counts when a push makes the motion reverse. A boink counts when
the two sides collide. This is the page the hosted demo serves. At start it
asks its own server for `api/counts`. The demo answers with shared counters.
A local copy gets no answer, so it keeps both counts in the current tab,
resets them on reload and sends nothing.

## Run locally

From the project root, start a static server with Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory site
```

Open [localhost:8000](http://127.0.0.1:8000/) in a browser with WebGL 2.
The model and three.js are included. There is no package install or build step.

For phone testing on a trusted local network, run `python serve.py` with
OpenSSL installed. It creates a self-signed certificate in `out/` and prints
the HTTPS address to open on your phone. Motion input needs a secure context
and may require a tap to grant permission. Dragging also works without a sensor.

Tap Studio to cycle through Thermal, Mesh, X-ray, Liquid metal, Soap bubble,
Jelly, Stress map and Touch heat. Use the zoom buttons or the mouse wheel.
The speaker beside zoom turns on sound. A harder collision makes a louder
boink. Reloading mutes the page again. Try `?lite` on slower devices.

Studio starts with the Christmas outfit. The bell and clapper swing with
the phone and the center tie. Set `CHRISTMAS` to `false` in
[stage.js](site/js/stage.js) and reload to use the regular outfit.

## How it works

- [Input](site/js/input.js) turns motion events and drags into forces.
- [Physics](site/js/physics.js) drives the rig with damped springs. The two
  sides have slightly different frequencies so they drift out of sync.
- [Studio](site/js/look.js) shades the skin and fabric. [Looks](site/js/modes.js)
  switches shaders on the same rig.
- [Bell physics](site/js/christmas.js) detects clapper strikes. [Sound](site/js/sound.js)
  generates both effects in the browser with Web Audio.
- [Cloth](site/js/cloth.js) slides the rear panel over the skin and swings the
  loose cords.
- [Model scripts](model/booboink/) generate the shape, fabric and rig in Blender.

## Rebuild the model

With Blender 5.1 on your path, run this from the project root.

```sh
blender -b --factory-startup -P model/build.py -- --no-render
```

This replaces `site/booboink.glb` and `site/booty.glb` and saves a `.blend` file
of each in `out/`. Omit `--no-render` to also render stills in `out/`.

The build prints the address of each model, such as `booty.glb?v=3f4ad9c5`. When
a model changed, put its new address at the top of [main.js](site/js/main.js), so
that a cache in front of the site never serves the old one.

## Disclaimer

The Booboink project is not affiliated with, endorsed by or connected to any
cryptocurrency, token or NFT. Neither the project nor its author has issued or
authorized one, and none is planned. Any that uses the Booboink name does so
without the project's involvement. The only official ways to support the
project are [GitHub Sponsors](https://github.com/sponsors/SlimeCodex) and
[Buy Me a Coffee](https://buymeacoffee.com/SlimeCodex).

## License

[MIT](LICENSE). The bundled three.js 0.170.0 files retain their
[MIT license](site/vendor/three/LICENSE).
