# Color and dithering

Written 23 December 2026. Every picture that Studio makes for a display has native colors, by
default with dots only in its photos and in fills of colors that the display lacks: the preview, the
Media Source, a send, a short message and the card for hanging a display. The option **Use only
native colors** is in the section **Colors** of Dashboard settings, and `display.nativeColors` in
the YAML tab. With it off, the color picker has **Custom color…**. The properties in Advanced have
**Dithering** for a part. A fill in the color of a [shade](#shades-made-of-dots) has its even dots.
The picker offers shades for fills, including backgrounds and rules that set a fill.
The other options and measured colors are still to come. This
spec belongs to the color targets in the [feature targets](../FEATURES.md): photos in the preview,
dithering only parts, native colors, and shades made of dots. It ranks below the
[vision](../VISION.md) and the feature targets. The steps are in phase 17 of the
[roadmap](../ROADMAP.md).

**Native colors** are the colors a display can really show, such as black, white and red.
**Dithering** mixes dots of native colors to imitate the ones it cannot show.

## The idea

Studio dithers, with the same library as the OpenDisplay integration, and sends a picture that has
only native colors. The preview, the Media Source and a send then have the same pixels.

```
ODL ─▶ odl-renderer ─▶ cut the margin ─▶ native colors and dithering ─▶ turn ─▶ PNG
```

Color is handled once, on the picture as it is designed and before it is turned for the display.
Turning first would give other dots than the preview shows.

## Rules

### Native colors only

- Each dashboard has the option **Use only native colors**, on by default.
- **On:** each pixel outside a dithered part becomes a native color. That includes the soft edges of
  pictures, icons and SVG drawings. [Below](#a-color-that-the-display-lacks) is which color.
- **Off:** any color can be picked, and the whole picture is dithered, except for [parts that are
  off](#dithering-parts). What has exactly a color of the display stays solid. The [replacements
  below](#a-color-that-the-display-lacks) only count for parts that are off, but with the method
  `none` a gray still becomes black or white on a display without grays, and never a color such as
  red.
- A color that no palette has is stored as a code such as `#12ab34`. It is accepted with the option
  on too, or turning it on would break the dashboard. The color picker shows it first then.
- The color a user picked is stored, not the color it became. Moving a dashboard to another display
  and back loses nothing: Studio asks about the colors that the new display lacks, also that of the
  background, and keeps each that the user does not replace. With the option off it does not ask.
  Without OpenDisplay from HACS it always asks and suggests the nearest colors.

### Dithering parts

- Each element, Inklet and container has **Dithering**: on, off, or the same as what it is in.
- The closest setting wins: element, Inklet, container, dashboard.
- Off is the [normal look](#a-color-that-the-display-lacks): text, icons and lines are solid, and
  light fills can still have dots. A photo that is off gets the nearest colors, without any dots.
- The setting of an Inklet counts for all it draws. Without one its photos are dithered, and the
  rest is like what the Inklet is in. If "the same as what it is in" is written there, that counts
  for its photos too.
- Image elements start with dithering on, also with an SVG drawing: without dots a light blue logo
  would vanish on most displays. Everything else starts with the setting of what it is in. The
  dashboard starts with it off.
- On a display without any color, such as black and white, photos become gray before they are
  dithered. Otherwise bright red and orange would count as white and vanish.
- The method, such as Burkes or ordered, is set once per dashboard (ROADMAP 14.1).
- Elements on top of a dithered part that are not off stay solid when they have native colors. In
  other colors they are dithered together with what is below them.

### Nearest color

- The library chooses it for each pixel that still has another color after Studio has replaced
  the [colors that the display lacks](#a-color-that-the-display-lacks).
- It uses the measured colors of the linked display where OpenDisplay has them, and the ideal colors
  of its color set otherwise.

### A color that the display lacks

The nearest color is often white, and a red text would disappear on black and white. So Studio
first replaces such a color by what it is used for:

| Used for | Color | What the display shows |
|---|---|---|
| **Ink**: text, icons, lines, outlines, the marks of a QR code, lines of a plot | Has a close color on the display, at most 30 degrees away on the color wheel | That color, so orange becomes red |
| | Nearly white, with a lightness above 0.9 | White |
| | Any other, also each gray | Black |
| **Fill**: the inside of a shape, both parts of a progress bar without a percentage, the background of the dashboard | Gray | Dots of black and white |
| | The display can mix it: a color of its own, or one between two that are at most 120 degrees apart | Dots of its colors, so orange is made of red and yellow |
| | Another color, with a lightness below 0.5 | Black |
| | Another light color | Dots of black and white, as light as the color |
| **Paper**: the background of a QR code, and of a progress bar with a percentage | Any | White under dark marks, black under light ones |

- Lightness is 0.299 red + 0.587 green + 0.114 blue, from 0 to 1.
- A gray pixel that is left, such as at the soft edge of a turned black text, becomes black or white
  on a display without grays, never a color.
- Ink is always solid. On a dotted fill it stays solid too.
- A color of the display never changes, except for the paper below.
- On a display with 4 or 16 grays the table does not count. Ink, fill and paper alike become the
  gray whose lightness is closest to that of the color, without dots, as in a photo. So red becomes
  the dark gray of four. A gray becomes the nearest one.
- If the marks and the paper of a QR code or a percentage become the same gray that way, the paper
  becomes white or black, whichever is further from the marks. That is so for a paper in a color of
  the display too. Marks and paper that the design gives the same color stay as they are.
- `colorUse` in the primitive definitions says what a color is for. Without it a color is ink.
  `colorUseWith` has another use for while a switch is on: a progress bar that shows its percentage
  writes it in the color of its fill or of its background, so the fill is ink then.
- A rectangle that is at most 2 pixels wide or high is a line, and its fill is ink.
- Where a photo has exactly the color of a dotted fill, it keeps its own dots.
- The pattern of the dots belongs to the display and not to the element. It has the method of the
  dashboard. With the method `none` a fill becomes the nearest color. A
  [shade](#shades-made-of-dots) has its own pattern with every method.
- `accent` counts as the color that the renderer draws for it.
- Only the picture changes, never the stored dashboard, its code or an export.
- The margin around the display has no dots.

### Shades made of dots

- Each shade is a fixed pattern of two native colors in steps of a quarter:

| Display has | Shades |
|---|---|
| Black and white | Light gray, gray, dark gray |
| Any other color | That color mixed with white and with black, such as pink and dark red |
| Red and yellow, but no orange | Orange |
| 4 or 16 grays | None are needed |

- A fill is a shade if its color is exactly a quarter, a half or three quarters between two colors of
  the display, rounded up or down. The dots of a shade repeat every 2 x 2 pixels. If more than two
  colors would do, the first in `palettes.json` count, so dark yellow is of black and yellow. Every
  other color has the dots of the method, also a gray that stands for a color such as light blue.
- **Made of dots** appears when Studio makes the colors, **Use only native colors** is on,
  the palette has shades and the part has dithering off, including by inheritance.
  The dashboard background follows only the display settings, in both the properties and
  Dashboard settings.
- A shape’s fill and rules that set it share the same choices, including the effect of
  `colorUseWith`. Container backgrounds and the Inklet color option `background` also count
  as fills. The gauge and thermometer ranges draw arc outlines, which are ink.
- Each choice shows its pattern. The field shows the shade name and stores its color code.
- The pattern is fixed to the display and not to the element, so areas next to each other match.
- Every dot is a native color. The dashboard’s dithering method does not change the pattern.
- A shade the display cannot make becomes the nearest shade or color it has.

### Preview

- The editor shows the picture that will be sent.
- A switch above the canvas shows the picture before color handling, for comparison. It changes only
  the view, and the display gets the same picture as before. It is off when a dashboard is opened, and
  cannot be used where the picture stays in full color anyway.
- The margin around the display shows elements that hang out, without dithering.

### Low contrast

The editor and "Try another display" warn about a text or icon that is hard to see. The check
(`low_contrast.py`) looks at the finished picture and changes nothing in it.

| Color | How light it is on paper, from 0 to 1 |
|---|---|
| White | 1 |
| Yellow | 0.83 |
| Green | 0.15 |
| Blue | 0.14 |
| Red | 0.11 |
| Black | 0.045 |

- These are typical values of e-paper, not those of the exact display. Any other color, such as
  orange or a gray, gets its value from the formula in `palette.py`.
- The contrast is (lighter + 0.05) / (darker + 0.05), between the pixels of the text and the 2
  pixels around them. Both are averages in squares of 8 pixels, so dots count as the shade they look
  like.
- **Hard to read:** the contrast is below 1.5 for more than a third of its pixels, such as yellow on
  white (1.2). Red on black (1.7) is dark but readable, so it gives no warning as long as the
  display has red.
- **Can hardly be seen:** the contrast is below 1.02 for more than 90% of them.
- What is covered or outside the display does not count. `KNOWN-ISSUES.md` lists what is not
  checked.
- If the picture stays in full color, the check looks at that. It cannot find colors that only
  become the same on the display.
- Sending, the Media Source, the pictures of the list, the guide and proposals of assistants do not
  check, because it takes time.

### When a picture stays in full color

Studio does the colors only if OpenDisplay then sends exactly these pixels. Otherwise the editor,
the Media Source and the send all have full color, and OpenDisplay makes the colors with the
settings of the dashboard. That is so:

- if the dashboard has another size than the display, because OpenDisplay resizes it,
- if the "Display mode" of the display in OpenDisplay is not the default. Such a drive mode can have
  its own colors,
- if Studio does not know the color scheme of the display,
- without a fitting library, or if it fails.

Dashboard settings say why, one reason at a time: the library, the "Display mode", the unknown
colors, then the size. Only the log tells that the library failed. Without a fitting library the
switch for the option shows on and cannot be changed, and the stored value stays.

If a display is set up anew after a picture was drawn for it, the picture is drawn again before it
is sent.

### Sending

- When Studio did the colors of a picture, it is sent with `dither_mode: none` and the refresh mode
  of the dashboard. Otherwise with the user's own dithering method, as today.
- A short message, the card for hanging a display and a test picture have the colors of the display
  they are drawn for, and no settings of a dashboard. They have `dither_mode: none` only if Studio did the colors.
- `tone_compression` is not sent. OpenDisplay from HACS refuses it for a display with a drive mode,
  and does not use it unasked. The integration that ships with Home Assistant has an older library,
  so Studio does no colors there.
- An automation of the user's own can send the Media Source without any option: dithering its pure
  colors again changes nothing.

## The library

Studio uses `epaper-dithering`, the library of the OpenDisplay integration. Home Assistant keeps
only one copy of a package, and the two OpenDisplay integrations need different versions:

| Integration | Needs | Seen in |
|---|---|---|
| From HACS | `epaper-dithering` 7.1 or newer, below 8 | 4.1.0 to 4.3.0 |
| Ships with Home Assistant | `epaper-dithering` 6.0.0 exactly, through `py-opendisplay` 7.15.0 | 2026.10.0 |
| Ships with Home Assistant | `epaper-dithering` 6.1.1 exactly, through `py-opendisplay` 7.18.1 | 2026.10.4 |

- Studio does not ask for the library in its own `manifest.json`. That could replace the copy the
  built-in integration needs.
- Everything in this spec works once OpenDisplay has loaded a release from 7.1 on, below 8.
- With any other version or none loaded, Studio sends full color as it does today, and says in the display
  settings that these options need OpenDisplay from HACS.
- Only one module of Studio talks to the library. It uses the copy that OpenDisplay has loaded and
  never loads one itself. Home Assistant may still exchange the package when it sets up OpenDisplay,
  and the copy that was loaded first stays in memory for both integrations.
- The measured colors come from `py-opendisplay`. The function for them, `get_palette_for_display`,
  is not part of its public interface yet, so that has to change there first.

## What was tested

On 23 December 2026, on a desktop computer:

| Test | Result |
|---|---|
| Dithering a dithered picture again, with 7.1.0: 4 color sets, ideal and measured colors, 3 methods, 18 combinations | No pixel changed |
| The same with 5.0.7, 6 colors, Burkes | No pixel changed |
| The same with 5.0.7 and automatic tone compression, the default of the built-in integration | 24% of the pixels changed |
| Solid red, black and white next to a dithered area, with 7.1.0 | Stayed solid |
| Time to dither 800×480 and 1200×1600, 6 colors | 37 ms and 183 ms |

Not tested: version 5.0.6 itself, a real display, and anything on a Home Assistant Green.

## Speed

- Dithering runs in the same job as drawing, under the same limit of two at a time.
- The dots of all photos are made in one pass over the whole display, and those of fills in one more
  for each color. The last four of those are kept. Of the photos alone it would take up to 58 ms
  less on 1200×1600, but the dots of a photo would move when another photo appears.
- Making the soft edges black or white came after the table below. On a display without grays it adds
  about 3 ms on 800×480 and 15 ms on 1200×1600.
- Measured on 27 December 2026 on a desktop computer that other programs were using too: the
  dashboards of `python -m scripts.performance`, drawn in the test environment. The median of five
  drawings after a first one, in milliseconds:

  | Dashboard | Colors | Everything, full color | Everything, native colors |
  |---|---|---|---|
  | `dashboards/kitchen`, 800×480 | 3 | 14 | 16 |
  | `primitives/plot`, 800×480 | 6 | 14 | 19 |
  | `primitives/dlimg`, 800×480, several photos | 26 | 23 | 58 |
  | `full/800x480`, one photo | 40 | 119 | 150 |
  | `full/1200x1600`, one photo | 113 | 177 | 304 |

- Measure dithering alone and with drawing on available hardware (R 17.1). If it delays
  editing, dither the preview when editing pauses.

## Tests

- The preview and the picture that is sent have the same pixels, at every rotation.
- With only native colors, a sent picture has no other color, for every color set.
- A second pass by the installed OpenDisplay integration changes nothing.
- A photo is dithered while a chart next to it is not.
- Each color of Studio has an answer on each color set, as ink and as fill.
- Each of the four levels of the dithering setting overrides the one above it.
- Moving a dashboard to another display and back gives the first picture again.
- Without the library, or with an old one, Studio still sends a picture.
