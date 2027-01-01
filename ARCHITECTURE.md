# OpenDisplay Studio architecture

[`KNOWN-ISSUES.md`](KNOWN-ISSUES.md) lists accepted limits and defects that users may encounter.

The dashboard document is the only source of truth for what is drawn. It contains the
display settings and a tree of containers, widgets and ODL primitives, and in Basic also
the grid of regions. The order of the items is the order in which they are drawn. Items
may overlap and carry persistent visibility and position-lock flags.

Studio stores the dashboards with their earlier versions (`versions.py`). Each may carry one mark,
`assistantChanges`: it was saved with changes of an [assistant](#ai-assistants). Proposals are only
in memory. For each display Studio stores the [schedule](#automatic-refreshing), [the rules and
messages that run now](#rules), the [settings](#margins), a [pause](#pause) and its end, the time of
the last update, the [last sends](#the-last-sends) and since when [its updates
fail](#a-display-that-cannot-be-updated). While Home Assistant is off it also has the [touch
areas](#touch-areas) of the picture on each display. It also stores the [group
templates](#group-templates) of the Library. The text of a message is never stored. For rules it
keeps until when their triggers were checked, and for a [list of dashboards](#lists-of-dashboards)
the place in it. Later it will also keep the user's own looks (ROADMAP 19.9). The options of the
config entry keep only whether [AI assistants](#ai-assistants) may use Studio.

A dashboard is `advanced` (the default) or `basic`, for good. A basic one is a grid of regions with
one widget in each, and the backend sets the frames.

`items` is a tree of `primitive`, `widget` and `container`. The last sibling is drawn on top. A
group is a container with `grouped: true` and no background. Children store coordinates relative to
their container; the compiler makes them absolute. A container directly on the display can have
`fillsWidth` and `fillsHeight`; the backend then sets that side to the working area.

Items may hang out of the display. Positions go from one display length before it to one length
after it, sizes up to twice the display (`validation.py`).

The frontend edits that document through Home Assistant WebSocket commands. It
does not persist dashboards in `localStorage` and does not render widgets with a
parallel HTML/CSS implementation.

Another display for the open dashboard and an imported file go through the same
steps in `display_change.py`: fit the elements, validate, find and map colors.
The answer is content for the editor, and nothing is stored. For another display,
`display-review.ts` finds what the user has to know first, from that answer and the
item bounds of the current preview. `display-trial.ts` goes the same way with a copy, for a
display that is only tried, and asks `preview_sending` for the picture.

A container with the full width or height gets the size of the display from `display_fill.py`, before
each validation, and from `display-fill.ts` after each edit. The document keeps the result in pixels.

Only the backend converts Inklets to a new version, in `items.py`. That check runs in the event
loop, where nothing can end a migration that hangs. So whatever is checked goes through
`widget_conversions.py`, which runs the migrations in threads with a limit of time and gives the
check a catalog with their results. A store takes its lock only after that, and a reload replaces
the catalog only while it holds the locks of the stores. So nothing is saved with an old catalog.
When the packages are reloaded, the editor sends those of the open dashboard and its undo and redo
steps to `opendisplay_studio/migrate_widgets`, and those on the clipboard when they are pasted.
`widget-versions.ts` puts the answers in place by content, so a late one never changes something
that was edited meanwhile.

`widget_reload.py` lets one reload run at a time, and those who ask meanwhile share the next one.
`subscribe_widgets` tells every panel the revision of the packages after each reload. A panel with
another one asks `list_widgets` (`catalog-watch.ts`), once the user is not in the middle of
something (`user-activity.ts`). See
[Loading and reload](docs/inklet-spec.md#loading-and-reload).

`widget_platforms.py` finds the integrations that bring Inklets of their own, and offers them as long
as an entry of theirs is not disabled. It loads each of their packages once, in a thread and with a
limit of time, before the lock of the reloads is taken. What failed, a package or the function, is
tried again in the same way when somebody asks for a reload, and when an entry of an integration that
had none in use is enabled or added. A function that failed is also asked again when an entry gets
ready. A file that cannot be imported or has no such function, and an `async` function that
hung, wait for the restart. Each reload puts them after the packages of Studio and of
the user. See
[Inklets of other integrations](docs/inklet-spec.md#inklets-of-other-integrations).

An uploaded package of an Inklet is only data until an administrator confirms it.
`package_upload.py` unpacks and checks the ZIP file in memory, `installed_packages.py` reads what it
would replace from the disk, and `websocket_packages.py` reports both. None of them runs code of a
package or writes anything. See [Review of an upload](docs/inklet-spec.md#review-of-an-upload).

`package_installation.py` installs, replaces and removes a package. It holds the lock of the
reloads, does the review again, and loads the package for the first time in `installing/`, beside
the installed ones, where it also looks which dashboards, templates and other Inklets could not be
used with it. `package_folders.py` moves whole folders by renaming them, and tidies up at the start
of Home Assistant if it stopped in the middle. Then the normal reload runs, still under the lock
(`async_load_locked`). See [Installing and
removing](docs/inklet-spec.md#installing-and-removing).

In the panel, `package-work.ts` goes from the chosen file to the result. It reads the file once and
sends the same bytes for the review and the installation. It belongs to `ods-app`, so the work goes
on when its dialog or the settings are closed, and the result is told where the user is by then.
`package-results.ts` turns answers and errors into that result, and `belongsToUser` in
`installed-packages.ts` alone decides which packages can be removed.

A photo goes to Home Assistant's own upload (`/api/media_source/local_source/upload`); the
integration has no command for it. In the panel, `photo-file.ts` checks and names the file,
`photo-upload.ts` sends one at a time, and takes only an answer that names that file.
`photo-target.ts` knows which element can take it, and keeps the place for a new one. The
shell keeps the upload and decides about the answer when it comes, because the field or the element
can be gone by then. Only then does the dashboard change. The element stores the path under `/media`
that `images.py` reads, and nothing else is stored.

With several elements selected, `shared-fields.ts` finds the settings they have in common. Fields
of primitives and options of Inklets count as the same under one name: the key, or `sharedAs` in the
definition of a primitive where another type has the same thing under another key (`fill` of an icon
is `sharedAs: color`) or something else under the same key (`width` of a line is not the outline
of a box). It is only for the section `appearance`, and no two fields of a type may have one name.
Nothing of it is stored.

`focus_x` and `focus_y` of an image say which part stays when it fills its frame. `studio: true` in
`dlimg.yml` marks them: they are stored only when set, `PrimitiveRegistry.without_studio_fields`
takes them out of the Code view and, in `images.py`, of images before the renderer gets them, and `visible: false` keeps them out
of the inspector. `images.py` cuts such a picture itself, right after loading. Without them nothing
changes for the renderer. `brightness`, `contrast` and `color_strength` are such fields too, but with
controls of their own: the shape `slider` is a whole number around 0 that is not stored at 0 and has no
template, and `needsColors: true` hides a field for a display without colors. `images.py` scales a
picture with one of them to its frame as the renderer would, and then changes it. `image_preview` (`websocket_images.py`, administrators only) gives the
panel the whole picture, upright and at most 640 px, through the same loader and its limits, one at
a time. The browser never loads the address itself, because it can be a camera or need a password.
So no answer and no log repeats an address: a warning names it without password and query, a message
of a camera or a media source that may hold one (`may_name_a_login` in `private_attributes.py`)
becomes a fixed sentence, and an unexpected error is logged with its type and place only.
`private_errors.py` takes web and Bluetooth addresses out of the errors of sending, of a dashboard
that cannot be drawn at all, and of what Studio reads of a display, for the user and the log. The
error of a single item or source keeps its text and traceback (`item_failures.py`), because the
author of an Inklet needs them.

A picture can be inside the dashboard: the `url` of an image is then a `data:` address, in capital
or small letters. With a PNG, JPEG, WebP or GIF in base64 it may be longer than any other address,
but all `data:` addresses of images together have at most 400,000 characters in one dashboard
(`MAX_EMBEDDED_LENGTH`, counted in `items.py`). `versions.py` still keeps at most 5 MB for a
dashboard: measured with one such picture and a short text, ten versions had 4.0 MB; with much
else in the dashboard fewer are kept. The error names the element and how many characters are
left. A picture in an option of an Inklet is not counted and keeps the limit of that option.
`embed_image {url, width, height, left}` (`websocket_images.py`, administrators only) makes such an
address with the loader of `image_preview` and stores nothing. The picture is upright, whole and
just large enough to cover a frame of that size, as WebP with quality 80, 70 or 60: the first that
has at most `left` characters. The panel counts what is left (`kept-picture.ts`), because the command
does not know the dashboard; saving checks the sum again. If none fits, the code is
`image_too_large`. A side above 16,383 pixels, the limit of WebP, is refused. Warnings and
the address list of an import show only the kind of such a picture (`without_picture_data` in
`validation.py`); addresses are still compared whole. The Code view shows it whole.

For both preview and Media Source resolution, the backend performs the same
steps:

1. validate the dashboard, which also turns the regions of Basic into frames;
2. put in the values of entities ([bindings](#bindings)), evaluate the expressions and find the
   fonts;
3. collect what data the widgets need, each source once, and read it from Home Assistant;
4. calculate the automatic layouts, and turn the tree with its relative coordinates into a flat
   list with absolute ones;
5. compile widgets and primitives into one ordered ODL element list, and load its pictures and
   recorded history;
6. bring each element to its place in the picture (`contained_drawing.py`): smaller for the frame
   of the display, moved by the margin, and turned with its Inklet or container
   (`turned_items.py`, `quarter_turn.py`). An item stores its upright frame and a `rotation` about
   the middle of it, and all steps before know only upright places;
7. render the list with the pinned `odl-renderer` package, with a margin around the display that
   only the preview keeps. It is larger if something turned does not fit in upright;
8. check the size of the picture and publish the PNG under a short-lived token URL.

Sending uses the same steps. `sending.py` draws a validated dashboard once, or once for each
different frame and [mark of a low battery](#mark-of-a-low-battery), and uploads the picture to one
display after the other through `opendisplay.upload_image`. The editor calls it with its working
copy, and the action `opendisplay_studio.send_dashboard` (`send_action.py`) with a saved Ready
dashboard. Each upload has a task of its own, because OpenDisplay cancels the task of an older
upload when a newer one arrives. `orientation_card.py` draws the card that tells which way up a
display hangs, with the same renderer. It goes through the same upload, but with the size and the
[native colors](#native-colors-of-a-display) of the display and no settings of a dashboard.
`calibration_pictures.py` draws the test pictures of a display (R 17.13) upright, to look at or to
send. They are no dashboards. A picture that was sent stays only in memory, and its send is in the
last sends like any other.
`upload_settings.py` alone turns the dithering and refresh mode of the dashboard into data of that
action, and leaves out what the installed OpenDisplay does not offer.

`message_picture.py` draws the picture of a short message (R 15.12) with the same renderer, black on
white. `message_text` trims the text and removes control characters. `message_element` finds the
largest size at which all words are whole. If the text does not even fit at 12 px, a word that is
too long goes on in the next line, and what has no room is cut off with "...". The room for it is
what the [margins](#margins) leave free, without a twentieth of the shorter side at each edge. The
text is made for that room and not made smaller afterwards. `hanging_rotation.py` says which way up
the picture is, because a message has no dashboard. The normal dashboard of the display counts
first, then the last one that a send showed there, then those that are linked to it, if they agree.
`hangingRotation` in the panel does not know the second one. `async_draw_message` returns the
picture for one display, in its [native colors](#native-colors-of-a-display) and with its [mark of a
low battery](#mark-of-a-low-battery). Any error in it becomes the same `OdlRenderError` without a
cause, because the first one can quote the text and errors are logged.

`sent_pictures.py` remembers, in memory only, a digest of the last picture each display
accepted, so that the action can skip a repeat. `async_upload` in `devices.py` keeps it up to
date for every sender in Studio. A listener for calls of OpenDisplay's own actions notices what
other senders draw. A picture is remembered only if nothing else can still arrive after it.

The same class numbers the requests to send as they come in, before anything is drawn. Right before
an upload, `sending.py` asks whether a later request has already begun one to that display, and then
sends nothing. So a slow drawing, or a slow upload to another display, never lets an older picture
replace a newer one. A later request that finds its picture on the display, or waits for an upload
of the same one, counts as well. A later request that cannot be drawn does not count, and other
senders have no number.

`send_rules.py` has the one decision whether a send may go now. It is a pure function of the time,
the origin and what is known of the display. `sending.py` asks it before drawing and again right
before an upload. The origin is an argument of every send: `person` for the editor and the card,
`automation` for the action, and for Studio itself `refresh`, or `rule` and `switch` for
[another dashboard](#rules). `GOES_AFTER` in that module says whose
sends each origin lets go first. `pending_sends.py` keeps the latest request of an automation for
each display that may not be updated yet, with one timer. It decides again when a delivery changes
or a send by a person ends. What is due goes out one after the other, because a Bluetooth adapter
has few connections. The refreshes share these turns (`turns.py`). Whatever has not ended after
`SENDING_LIMIT` holds nothing up any more. A request gets its place among those that wait when it
comes in, but the number that orders the pictures only when it is taken up, so a picture sent in
between does not make it an older one. While a person sends to a display, from the request on,
automations wait: else one that begins during the drawing would have the higher number. Each
`Delivery` keeps the origin of its send, so automations also wait while OpenDisplay holds the
picture of a person for a sleeping display. The end of that wait is a change of the delivery like
any other. Its latest end is known, so nothing waits for good. `delivery_times.py` stores when a
picture last got to each display, together with its last sends, in a file of its own. That is
written 10 seconds after a result, at most every 15 minutes, and at a normal stop. On a display with
[rules](#rules) it is written 1 second after another dashboard than before got there. What waits
ends with Home Assistant, or when the config entry of Studio is unloaded for more than a minute.

### The result of a template

`evaluate_template` (`websocket_expressions.py`, administrators only) tells the panel what a field
gets from a template that somebody writes, or its error, and what the template read. It gets the
template, the field, the type of the primitive, the size of the display and whether the element is
in a container. `expressions.py` checks and evaluates it with the code for a picture, so the limits
and the words are the same. It stores and draws nothing, so it does not wait for the renderer. Like
the templates of a picture it runs in the event loop, without a limit of its own.

### Bindings

A field can depend on an entity without a template. How is then stored in the `bindings` map
of the element, beside the literal, as a template is stored in `expressions`. `bindings.py` checks
the map, and `bound_values.py` replaces each binding by a plain value before the layout.

- The literal stays as it is. A field has a template or a binding, never both.
- All states are read once, before anything is measured. So the layout, the picture and the Code
  view, which shows the value, always agree.
- Nothing that was drawn from an entity is stored, also not its last known value.
- The check of a proposal reads no entity ([What a picture may read](#what-a-picture-may-read)).
- The kind of a binding follows from the field, and `bindable_fields` in `bindings.py` is the one
  place that says which:

| Kind | Fields | Plain value |
|---|---|---|
| `entity` | those with `entityValue` in the definition of a primitive, today the text of a Text element | The state as a text |
| `rules` | each color of a primitive (shape `color`), but not one nested in a list, such as the lines of a plot | The color of the first rule that fits, or else the literal |
| `condition` | `visible` of every element, also of an Inklet or a container | `hidden`, unless the state fits. An element that is hidden by hand stays hidden |

- What a condition hides is hidden before anything is placed. So a layout closes the gap, the Code
  view leaves it out with all that is in it, and only the entity of the condition is followed.

[Studio functionality](docs/studio-functionality.md) says what is shown in each case. Options of
Inklets and the background of a container have no bindings.

### Margins

The frame around a display can hide some pixels at its edges. `display_settings.py` keeps how many,
for each display, in `opendisplay_studio.displays`. `display_entries.py` has what this file shares
with that of the schedules: a damaged entry is kept and does nothing until the user changes
something for the display, which starts from nothing. A file that cannot be read is never written
over. An entry has `margins` (`top`, `right`, `bottom` and `left`) and `configuredRotation`. The
edges are those of the picture that the display was sent when they were saved. OpenDisplay may turn
pictures by another rotation later. The hidden pixels stay at the same place of the glass, so the
margins turn with it. No dashboard, version, export or YAML has them.

`margins.py` is pure. It turns margins to the edges of a dashboard and returns a `Fit`: the largest
place with the proportions of the dashboard, in the middle of what can be seen. `fit_on` decides
whether there is one. The display is the one a picture is sent to, and for the previews, the
thumbnails and the Media Source the one the dashboard is linked to. There is none without a display,
for one that was removed, when nothing is hidden, and when the picture has not the size of the
display. OpenDisplay shrinks such a picture, and nobody can tell where it ends up. There is none
either when the display was replaced by one on which the margins hide more than half. `marginsError`
says so, as it does for a damaged entry.

With a `Fit`, `fit_elements.py` makes the finished elements smaller, after the layout and right
before the drawing. A scaled picture would have gray pixels, or letters without some of their lines.
Every element stays at its number, because the renderer names the one that fails by it.

- Positions are rounded down, so what touches still touches.
- A size is at least 1 px. The steps of a row are rounded down, or a long row would grow out of its
  place.
- Texts of one font and size keep one size. It gets smaller until each of them takes no more lines
  than before, shows as much and is hardly wider than its place.
- A module of a QR code is a whole number of pixels. The code can be larger than its place, but
  never hangs out of the visible area because of that.
- `itemBounds`, `itemPivots`, the YAML and the warnings stay those of the dashboard.

Without a `Fit` nothing of this runs, and the bytes of the picture are the same as ever. For a
display the picture is cut to the place of the dashboard, with the background around it. The editor
goes on to see what hangs out.

`opendisplay_studio/set_display_margins` takes `device_id` and `margins` with all four edges, in
whole pixels of a picture as it is sent now. It is for administrators only. Left and right together
can hide at most half of the display, and so can top and bottom. Four zeros remove the entry. The
answer is `{margins: {...}}`. The errors are `display_unknown`, `display_unavailable` (its size is
not known), `invalid_margins` and `save_unconfirmed`. `subscribe_displays` and `list_devices` have
the `margins` of each display, and `marginsError` if they do not count. `compose_preview` answers
`hidden`, the margins at the edges of the dashboard, and `fit` with `scale`, `x`, `y`, `width` and
`height`, both only if there is a `Fit`. Changed margins make a display due that Studio keeps up to
date.

In the panel, `ods-display-margins` has the fields and `margin-saves.ts` stores them.
`display-margins.ts` is pure and turns the edges to a display as it hangs. On the canvas everything
stays in pixels of the dashboard. Only the picture is larger, so that the dashboard in it is where
it was, and `ods-frame-cover` draws the hidden edges (`framed-picture.ts`). After a save `ods-app`
composes the open dashboard again.

### Touch areas

Any item can have `touch: {name}`, which makes it a touch area (R 21.1). Areas with the same name do
the same, so a name need not be unique. A dashboard has at most 50 areas, and the names of swipes
and of the states `unknown` and `unavailable` cannot be used, in small or capital letters. The mark
is part of the dashboard, so copies, templates, files and the YAML have it. The ODL does not.
`touch-mark.ts` has the same limits for the editor.

`touch_areas.py` is pure. It returns the areas of one picture after that is drawn, so templates,
layouts and what failed are known. They are part of the `RenderedDashboard`, because a display goes on
to show a picture when the dashboard is changed.

- What is hidden, failed, draws nothing or lies outside of the display has no area. An Inklet that
  asks for a source has one, and so has an empty container.
- `box` is the upright box around what is seen of the item, after its own turn and those of the
  containers around it, cut at the edge of the display. It is in pixels of the dashboard, before the
  [margins](#margins) and the rotation of the display. For a primitive with a turn of its own,
  `TurnedItems.async_seen_box` takes the element as the renderer gets it. Without a `pivot` there it
  measures the ink, also that of an image or a plot, because the renderer turns about its middle.
- `reach` is the box made at least 9 mm wide and high, but at most a quarter of the shorter side.
  `pixels_per_mm` in `devices.py` reads how fine a display is. One that does not say it counts as 230
  pixels per inch. The reach depends on the display and not on the picture, so it is not kept with it.
- `area_at` says which area a point belongs to: of the boxes there the one drawn last, so a child
  before its container. Only where there is no box it is the area with the nearest box whose reach
  holds the point.

`compose_preview` answers `touchAreas` with `itemId`, `name`, `box` and `reach`, for the display that
the dashboard is linked to. The canvas draws exactly these and calculates none, so an area that was
moved follows with the next picture.

`touch_point.py` is pure too. `SentAreas` has the areas of a picture and how it was made of its
dashboard: the size, the rotation, the window of a `Fit` and the size of a finger. It goes with the
picture, in `Drawing`, `Delivery` and `KeptPicture`. `touched` takes a point as the display tells it,
in pixels of the panel before any turn. It undoes the rotation in the configuration of the display,
then that of the dashboard, then the margins, with the rounding of `Fit`.

`shown_areas.py` says which areas count on a display (R 21.2). `ShownAreas` follows `SentPictures`:

- The areas are those of the newest picture, once that surely arrived. After a failure, an upload that
  nobody confirmed, a message, an orientation card or a test picture there are none.
- The old ones are given up when an upload begins. They do not come back if that picture is queued,
  dropped or expires, because a part of it or all of it may be on the display already.
- During an upload, and while any picture waits for the display, there are none. A touch that began
  before the end of the upload does not count.
- There are none after something else sent to the display, or after OpenDisplay delivered a picture
  that is no send of Studio, or one that Studio had given up. The first is heard from its call. Home
  Assistant tells which devices a room, a floor or a label means. If it cannot, no display has areas
  any more.
- OpenDisplay does not end a `drawcustom` when Studio sends. So there are none on a picture that
  arrived within five minutes after such a call of something else, if no image entity can tell.
- If the image entity of OpenDisplay could tell when the picture arrived, it has to say the same now.
  After a reload of OpenDisplay it knows of no picture, so there are no areas until the next one. If
  that entity is disabled, the areas go on to count, as a reload changes nothing on the display.
- There are none once the size or the rotation in the configuration of the display is another one.
- A send of the same picture uploads nothing, but its areas count from then on, unless it was asked
  for before the last one. They can have other names, so a touch that began before does not count.

A restart of Home Assistant changes no display, so the areas count after it too. `stored_areas.py`
is their form in the file of the last sends, `opendisplay_studio.deliveries`: the panel, the size, the
rotation and the window of the dashboard, the size of a finger, and the id, name and box of each area.

- Only the last write of a proper stop has them, and only those that count at that moment. So there
  are none after a crash, and none if an upload ran or a picture waited.
- `DeliveryTimes` reads them once and saves the file without them before anything can send. If that
  save cannot be confirmed, they do not count either.
- The image entity of OpenDisplay knows of no picture after a restart. As soon as it tells of one,
  also of one that waits, something else sent, and the areas are gone for good. They do not come back
  when a reload of OpenDisplay clears that entity.
- `ShownAreas` listens before the file is read. Where something else sends meanwhile, or the image
  entity told of a picture, the stored areas do not count. Those of the other displays do.
- Damaged ones are left out, by the limits of a dashboard: 50 areas, their names, and boxes that are
  on it. In that case the log says for how many displays. An older version of Studio ignores them and
  writes the file without them.

`event.py` has the event entity "Touch" (R 21.3a) of each display for which OpenDisplay from HACS has
an entity `touch_0`. Home Assistant's own integration has none. `touch_gesture.py` is pure and follows
the finger from `touch_down` over `touch_move` to `touch_up`:

- A tap moves at most 6 mm and takes at most 5 s, and both ends are on the same area. A swipe goes at
  least 20 mm, and twice as far along one side as along the other. Anything else is nothing.
- Without its begin, or after 5 s without news, a touch is nothing. A new begin replaces the old one.
- The types of the event are the four swipes and the names of the areas in the dashboards that fit the
  display, and of those that it shows. A trigger of Home Assistant can choose a type, but no attribute.
  A tap has `area`, `x` and `y`, in pixels of the panel, and both have `dashboard_id` and `dashboard`,
  which are empty if nobody knows what the display shows.
- A tap counts only for the areas of `ShownAreas`. A swipe needs no known picture. Its direction is
  turned back like a point, by the rotation of the display and that of the dashboard if it is known.
- Nothing counts that begins before the end of an upload or of the wait of a picture, or during an
  upload. If the entity of OpenDisplay goes away meanwhile, the touch is lost.
- `dashboard_id` and `dashboard` are kept with the areas, because another dashboard with the same
  picture can bring its own ones.
- An entity of OpenDisplay that comes back is no touch, by the same `press_in` as for rules.
- It is triggered once for each gesture. So a rule takes it for a press and starts at once. A rule for
  a list knows it by the four swipes among its types, and takes each event for a whole press, also
  that of an area called `touch_down`.

### Group templates

`group_templates.py` stores the groups that were saved from the editor, in
`opendisplay_studio.group_templates`: an id, a name, two times and the
[file of the group](docs/studio-functionality.md) each. There are at most 100, no file is larger
than 500 kB, and no two have the same name. Dashboards do not know them: what is inserted is a copy.
So the panel reads a template with `get_group_template` and puts it in through `prepare_group`, as
the group of a file, which also brings its Inklets to the installed version.

Every template is checked when the store is read and when the packages are reloaded. One that fails
is kept as it was read, is listed with the reason, and can be exported and deleted. When the file
itself cannot be read, or a newer Studio has written it, nothing is written. `websocket_templates.py`
has the commands, and `subscribe_group_templates` sends the list again after each change.

### Mark of a low battery

`battery_mark.py` is pure and returns the elements of the mark: a white plate with a black battery
and a little of the accent color in it. `needs_battery_mark` asks `DisplayBatteries` (see
[Condition of a display](#condition-of-a-display)) and the settings of the display. `picture_traits`
in `delivery.py` joins that with the `Fit`: it has all that a display changes about a picture. For
a preview, the list, a version and the Media Source it is that of the linked display. For a send,
each display has its own. The dashboard is compiled once and drawn once for each different
`PictureTraits`. One with [data of the display](#data-of-the-display) is the exception.

`ContainedDrawing` puts the elements after those of the dashboard. So they lie on top, are made
smaller with a `Fit` and are turned with the picture. They belong to no item. If the renderer ever
refuses one, the picture is drawn without the mark and the log says so once. The mark is not in the
YAML, `itemBounds`, a version, an export or `dependencies`, so it never makes a display due. The
next update draws it, and because the pixels differ it is sent.

`lowBatteryMark: false` in the entry of a display turns the mark off. Nothing is stored while it is
on. `opendisplay_studio/set_display_battery_mark` takes `device_id` and `shown`, for administrators
only and also while the display is not loaded, and answers `{shown}`. The errors are
`display_unknown` and `save_unconfirmed`. A wrong value makes the whole entry damaged, so its
margins do not count either. `subscribe_displays` still tells the part that is valid by itself,
beside `marginsError`, so that saving what the panel shows loses nothing. When the user then changes
the mark, the margins stay and count again if nothing is wrong with them, and the other way round. A
change makes a display due that Studio keeps up to date, but only if its battery is low.

`compose_preview` answers `batteryMark: true` if the picture has the mark. In this answer alone the
battery sensor of the linked display is among the `dependencies`, unless the mark is turned off, so
that an open editor follows it.

### Native colors of a display

`PictureTraits.colors` has the palette of the display and the dithering method, or None for full
color: without a fitting `epaper-dithering` in memory, for a color scheme that Studio does not know,
for a drive mode, or if the picture has another size than the display. `native_palette` in
`devices.py` keeps the last palette of each display in memory for the time that it is not loaded,
and else takes that of the dashboard. `OdlRenderResult.has_native_colors` says whether the step
worked. Before drawing, `missing_colors.py` replaces the colors that the display lacks in a copy of
the elements, by the `colorUse` of the primitive definitions. Light fills keep theirs, and
`native_colors.py` makes dots of them afterwards: the same 2 x 2 pixels over the whole display for a
color exactly a quarter, a half or three quarters between two of the palette, and those of the
method for any other. With `display.nativeColors: false` nothing is replaced, and the whole picture
is dithered, except for parts whose `dithering` is off. `Placed` in `flatten.py` knows the closest
`dithering` of each item, and `ContainedDrawing` hands on what follows for each element. What is
dithered, and what is off by a setting, is drawn once more alone, to know its pixels. So are photos
that are off, if something else is off too and a light fill gets dots. If any of it fails, the
picture is drawn again as it was designed. Only if it worked `sending.py` asks for `dither_mode:
none`. Otherwise the upload has the method of the dashboard. A message and the card for hanging ask
`colors_of_display` in `delivery.py`, and `settings_of_picture` for the same setting. `panel_traits`
is what a display is set up as. It is part of `picture_key`, and is compared before each upload with
what it was when the picture was drawn, in `async_send_picture` too. If it differs, the picture is
drawn again. See the [color spec](docs/color-spec.md).

If a render `checks_contrast`, `low_contrast.py` finds the texts and icons that are hard to tell from
what is behind them. They are drawn once more, each in a color that is its number, and compared with
the finished picture. `ContainedDrawing` makes one warning for each item of that. Only
`compose_preview` asks for it, and `preview_sending` with `checks_contrast`, which the trial of a
display sets and the guide and proposals do not. The latter answers `contrastWarnings`.

### Pause

`pauses.py` (`Pauses`) keeps which displays are paused in `opendisplay_studio.pauses`:
`{"until": <time>}` for each, with null for a pause without an end. It is one more `EntryKind` of
`display_entries.py`. The end is a moment in UTC. Once it has passed the pause is over, but it is
not taken out of the file, so a clock that is wrong for a minute after the start ends no pause for
good. One timer looks at the next end, and at least every 15 minutes while any end is stored.

`decide` answers `Paused` to everybody but a person, before the interval and the quiet hours:

- A refresh is not drawn. Its display stays due, and `forget_failures` lets it go right after the
  pause.
- The request of an automation ends as `paused`. `unfit_displays` runs before that, so a display
  that is not loaded or has another size is still an error. `PendingSends.remember` keeps nothing
  for a paused display, and `look_again` drops what waits when a pause begins. Both are in the log
  of the last sends, blocked refreshes are not.
- A drawing that goes on ends at the check before its upload. An upload goes on, and so does a
  picture that waits in OpenDisplay.

`opendisplay_studio/pause_display` takes `device_id` and `minutes`, 1 to 43200 or null for no end.
It is no time, because the clock of the browser may be wrong. `opendisplay_studio/resume_display`
takes `device_id`. Both are for administrators only and answer `{pause: {until}}`, or
`{pause: null}`. The errors are `display_unknown`, `invalid_pause` and `save_unconfirmed`. If the
file cannot be read, no display counts as paused, and `subscribe_displays` has the `pausesError`
`pauses_unreadable`.

In the panel, `ods-display-pause` pauses and resumes, and `pause-saves.ts` stores that. Like
`margin-saves.ts` it is a `DisplaySaves` (`display-saves.ts`): one save for each display. After no
answer it stays in doubt until the backend tells that the display has the value, in news that come
after the failure (`noteNews` in `ods-settings-displays`). The error about a pause also goes once
the backend tells another pause than when it failed. For a new length that is another end than
before, because the old pause can have an end too (`replaces` in `PauseChange`).
`display-pause.ts` is pure and has the lengths and the sentences. A pause is over when the backend
says so, never by the clock of the browser. `nextUpdateText` has what the details say about the next
update, and `afterSendText` what follows a send in the editor. Both know what a pause holds back.
That the picture stays is said only while `isSentThere` (`delivery-status.ts`) holds: the sent
picture is on the display or still waits for it, and no other one took its place or is on its way.

### Rules

A rule says: when one of its triggers fires, show this dashboard on this display. Or it moves the
[list](#lists-of-dashboards) of the display.

`rules.py` is pure and says what a rule may hold. The rules of a display are the key `rules` of its
schedule in `opendisplay_studio.schedules`, in the order in which they were made. Each has `id`,
`name` (1 to 100 characters), `enabled`, `triggers` (at most 10), `show`, `forMinutes` (1 to 10080)
or `until` (`HH:MM`) or neither, and `urgent`. `show.dashboardId` is null for the normal dashboard.
Instead of it `show.move` is `next` or `previous`. Such a rule has no end, so `forMinutes` and
`until` are refused with it. The triggers of a rule have at most 16 KB, and a
display has at most 20 rules.

- The `triggers` stay exactly as Home Assistant's picker gave them. What its validation returns has
  templates and times that JSON cannot hold, so `async_checked` in `rule_triggers.py` works on a
  copy. It turns every exception into a refusal: the library that checks differs between versions of
  Home Assistant, and a custom integration can raise anything.
- A rule that cannot be used, or has a key that Studio does not know, is a `DamagedRule`. It harms
  neither the other rules nor the schedule. `ScheduleStore` always writes back what it read and
  changes only the rule that was asked for, so a damaged one stays as it was until the user deletes
  it. Its ID for the panel is made from its content.
- `Schedule.as_dict` leaves the rules out. A change of a schedule that cannot be used starts from
  the defaults, but keeps the rules beside it.

Three commands, all for administrators only:

- `opendisplay_studio/set_display_rule` takes `device_id` and `rule`. Without an `id` it is a new
  one and gets an ID, else it takes the place of the rule with that ID. The answer has the `rule` as
  it is stored. The panel also sends `based_on`, the rule that the edit started from. The store
  compares it while it holds its lock, as JSON: there `1` is not `true`, but the same as `1.0`. If
  another rule is stored by now, the error is `rule_changed`, unless that is the sent one already.
  `based_on: null` stores a new rule under the ID that it brings. So a save without an answer can be
  sent again and never makes a second rule. A dashboard and triggers that stay the same are not
  checked again, so a rule can be renamed when its dashboard is a Draft or an integration is gone.
  The errors are `display_unknown`, `display_unavailable`, `display_size`, `dashboard_unknown`,
  `dashboard_draft`, `dashboard_broken`, `no_normal_dashboard`, `invalid_rule`, `invalid_trigger`
  (with the words of Home Assistant), `rule_unknown`, `rule_changed`, `too_many_rules` and
  `save_unconfirmed`.
- `opendisplay_studio/turn_display_rule` takes `device_id`, `rule_id` and `enabled`, and changes
  nothing else of the stored rule. Only the triggers have a size limit, so each rule can be turned
  off. The errors are `display_unknown`, `rule_unknown`, `invalid_rule` (it is damaged) and
  `save_unconfirmed`.
- `opendisplay_studio/delete_display_rule` takes `device_id` and `rule_id`. The errors are
  `display_unknown`, `rule_unknown` and `save_unconfirmed`.

`subscribe_displays` has the `rules` of each display, empty beside a schedule that cannot be used. A
rule that does not work has a `problem`: `invalid_rule` (then only `id` and `name` are told),
`invalid_trigger` with `problemText`, what Home Assistant says about it, `trigger_missing` (an
entity or a device in it is gone, or the entity is disabled), `no_normal_dashboard` (it shows the
normal one, and there is none), `no_list` (it moves a list, and none is in use), or
`dashboard_unknown`, `dashboard_draft`, `dashboard_broken` or `display_size`. If nothing else is
wrong, `too_often` says that Studio ignores the rule until `ignoredUntil`. `RuleChecks` in
`rule_checks.py` checks the triggers while a panel listens. Home Assistant may have to load an
integration for that, so a problem of a trigger can follow in the next message. It checks again when
a rule changes, a config entry is loaded, or an entity comes, goes, is enabled or disabled, or gets
another ID. A check that takes longer than 30 seconds is an `invalid_trigger`. A `time` trigger
whose helper is missing has the problem `trigger_missing`.

**The triggers.** `armed_rules.py` (`ArmedRules`) has the triggers of each rule that is on, with the
helpers of Home Assistant (`async_listen_to` in `rule_triggers.py`). One that fires calls
`RunningRules.start`, and nothing else happens: there are no conditions, delays or actions, and the
`variables` of a trigger are left out.

- They begin before the event of the start of Home Assistant, so that a trigger can hear that.
  They end when Studio is unloaded, and for one rule when it is changed, deleted or turned off, or
  its display is removed. A rule is armed anew only if its triggers change, because a "for 5
  minutes" begins again then.
- Home Assistant plans a `time` and a `time_pattern` trigger ahead, and does not do so again in
  another time zone. When the zone is changed in the settings, Studio ends these at once and arms
  them like new ones, also those in a list. If one is refused then, the panel says so and it is
  tried again. The other triggers go on. A time that comes in the moment of the change can be
  missed, because nothing is made up for then. `RunningRules` looks at the ends of what runs again.
- Each trigger is checked and armed by itself, so one that is refused harms no other one, also of
  the same rule. One that takes longer than 30 seconds is refused too, and stopped if it works
  later. Studio tries again 5 seconds after the last config entry was loaded, after the start, and
  when the rule is saved. The log says once that a rule does not work, but not why: the words of
  Home Assistant can hold a part of a template. Only the panel gets them.
- A picture that a rule sends has a context whose parent is that of the trigger. So the logbook
  knows where it came from, and it is no send of a person.
- `press_in` decides whether somebody pressed a button or touched the display: the entity that fired
  is a `button`, an `input_button` or an `event`. When such an entity comes back, a trigger for its
  state fires too. That starts nothing. A remote that is no such entity cannot be told, so its rule
  has to be urgent.

**A rule that fires again.** If its dashboard is shown already, it only lasts longer. Nothing is
sent, and what a person sent since it began stays. That is so for an hour after each time that it
fired. Later it counts as a new start, or a rule for 22:30 would do nothing on the second day. A
press always is a new start, and draws the dashboard again with the data of now. Only within 10
seconds of the last drawing it does not, because OpenDisplay tells of a touch many times a second.

**A rule that fires too often.** `rule_limit.py` counts how often each rule begins to be drawn on
its display. After 12 changes within an hour its triggers start nothing until the first of them is
an hour ago. The log says so once, and again only after the rule was quiet for an hour. A press and
a fixed time that is made up for never count, and what only lasts longer is no change. Nothing of
this is stored. Of the starts that were ignored on a display, the last one of a rule without an end
is made up for when its hour is over. Else the display would say for good that a door is open. It
counts from when the rule fired: another rule or a picture that came later is newer, and a rule
with an end that still runs stays on top. The rule counts as it is by then. The start is forgotten
if the rule is deleted or turned off, gets other triggers or an end, if another rule without an end
starts, and if the user ends what runs. If the clock goes back, a start that lies ahead becomes the
present, for what runs and for this one alike, and the order in which they came stays.

**Fixed times that were missed.** `rule_clock.py` is pure and knows the fixed times of the `time`
triggers. It knows none for a helper, a sensor or a template. `checkedAt` in the file below is up to
when Studio heard all triggers of a display. When Studio begins, a rule whose fixed time came after
that starts as if it had fired then, at most 8 days back. So Morning is shown if Home Assistant was
off at six, for as long as it would still run. The newest start wins, as ever. A rule that was shown
at that time only lasts longer, as if Studio had run. Other triggers are never made up for. A rule
with an end that is new, is turned on, or gets other triggers or another end starts the same way:
Morning made at seven is shown today.

**What runs** is only `{kind: "rule", ruleId, startedAt}`, and `shownSince` if it was started again
since it is shown. The dashboard and the end always follow from the rule as it is now, so nothing
has to be done when it is edited, or when the time zone changes. `what_runs.py` is pure.
`what_should_show` returns the dashboard of the newest rule that is not over and whose dashboard can
be shown (it is there, Ready, valid and has the right size), else that of an older one, else the
normal dashboard. A start puts a rule on top and counts anew. One without an end removes the earlier
ones without an end. `until` is the next time that the clock says so after the start.

**A short message** runs beside the rules, like one with an end that is in a hurry. The action
`opendisplay_studio.show_message` starts it. `MessageRefresher` [sends it](#automatic-refreshing).
`Message` in `what_runs.py` has an ID of its own that begins with `message-` (`is_message_id`). It
stands wherever that of a dashboard stands: in the target, the last sends and the forecast. So its
start, its end, the return and the order are those of rules. It can always be shown. It is stored as
`{kind: "message", id, startedAt, endsAt}`, with at most 7 days between the two times.
`RunningRules.show_message` counts at most 12 new ones an hour on a display, in a `RuleLimit` of
their own.

`show_message.py` has the action. For each display it checks what could keep the message there for
good or bring it too late: no usual dashboard or one that cannot be shown (`ready_dashboard`,
`check_display`), a pause and the limit. It draws and sends nothing itself and answers at once, as
the start of a rule does. All displays begin in one step without an `await`. A message that a pause
keeps away is only an entry in the last sends, with `message-` as its ID. The errors for several
displays and the texts of the answer are shared with `send_action.py`.

After a restart the text is lost, and nobody can draw the message again. All it can do is stay on
the display until its end, or until Studio sends anything else there. Then it is over for good:

- When Studio begins, unless `_is_there_for_sure`: the newest of the last sends is of this message,
  Studio sent it, no older picture arrived after it, and it surely counted (`_has_counted`). An
  unconfirmed send did if the last delivery is not before it and cannot be that of another send at
  the same time. In doubt the display gets a picture too many.
- When the upload of the next picture begins, whoever sends that. If it fails, nobody knows what the
  display shows.

`_left` is the one piece of evidence that a display may show a message. It is set when the upload of
a message begins, and a later message replaces it. It goes when a picture that is no message has
surely arrived, when another sender replaces the return that waits for the display, or with the
display. Once its message does not run any more, however that ended, the display needs a return
(`_needs_return`), which `_look` adds to whatever else follows
(`_change_from_message`). So neither an upload that was only stopped, nor a time without a usual
dashboard, nor another restart keeps a message there. A message that still runs under a rule is no
reason for a return, so the rule keeps its pace. In the file it is an ordinary record of a message
that is over: `endsAt` is when it really ended, so it never runs again. The log decides only when
Studio begins, for example after a power failure in which the file lost the record.

The send of a message, and the one that takes its place, are written to the file after 1 second,
also without rules.

`running_rules.py` (`RunningRules`) keeps what runs in `opendisplay_studio.running`: `{"displays":
{<owner>: {"running": [...], "checkedAt": <time>, "place": {...}}}}`. The owner is the device ID so
far. What it does not know in that file stays there: other keys, and what runs with another `kind`.
A display where nothing runs has no `running`, and one without rules no `checkedAt`. Without that,
nothing is made up for. The file is written 1 second after a change, then at most once a minute, and
at a normal stop. After a power failure `checkedAt` can be old, but a rule that started since then
is in the file. If it is damaged, nothing runs. One that cannot be read at all, like that of a newer
major version, is never written over: rules run then, but only until the next restart. A timer looks
at the next end, and at least every 15 minutes while anything runs.

A **change** (`due_changes.py`, pure) is another dashboard that the display has not got yet. It is
in a hurry (`at_once`) when a rule starts that has an end or is urgent, and when somebody pressed a
button. Else it is `paced`. If the user gives the rule an end or makes it urgent, or takes that
back, while its picture still waits, the pace follows, except after a press. It is a **return** if
the display may still show the dashboard of a rule that is over, or if the user ends what runs. That
is in a hurry too, and so is whatever comes next until the display has got something else. A rule
that ends before its dashboard went out leaves nothing to return from, and a rule without an end
that gets another dashboard keeps the shortest interval. A rule that shows the normal dashboard for
a while ends like any other. Failures from before a return do not delay it.

What a display shows now is worked out in one place, `showing` in `due_changes.py`, from the newest
picture and the last send in the log. A picture of Studio that failed or still waits may be there,
and so may the one before it.

A change is there until its picture arrived, or was accepted by an integration that tells nothing.
Whether it is **due** is never stored. It follows from the newest picture for the display each
time: not while that brings the change, or is one that somebody asked for later, but again as soon
as that is lost.

What somebody else sent stays at the end of a rule, unless a rule that still runs started after it.
If the user ends what runs, the normal dashboard replaces it at once, and only what is asked for
after that is later. If the user chooses another normal dashboard, that goes out at once only if the
display may show what is over, else like any other that is chosen. A press counts until a person
sends something after it.

No change is stored either. After a restart it follows from what runs and from the last sends
(`send_log.py`):

- What a person or an automation sent stays, unless a rule that still runs started after it.
- A rule with an end that still runs is sent once more. One without an end is sent if the display
  shows something else, and as a return if that was the dashboard of a rule with an end.
- Else the normal dashboard returns if a rule ended meanwhile, or if the display still shows the
  dashboard of a rule. The causes in the log tell whether a dashboard was that of a rule. If they do
  not, a rule that is on and has this dashboard does.

It is the same when Studio is only loaded again. The pictures since the start of Home Assistant are
still known then, so a start that has not gone out yet is not lost.

`AutoRefresh` has a `DisplayRefresher` for the dashboard that should be shown. That of a dashboard
which can come back rests, sends nothing and notes what changes. So nothing that is over can go out:
no request is stored, and `is_overridden` asks once more right before the upload.

| Origin | Used for | Shortest interval | Quiet hours | Waits for |
|---|---|---|---|---|
| `switch` | a change in a hurry | no | no | a person who sends now, and the picture of a person that waits for the sleeping display |
| `rule` | a `paced` change | yes | no | the same, and an automation that asked later |
| `turn` | the next dashboard of a [list](#lists-of-dashboards) | yes | no | people and automations |
| `refresh` | the content | yes | yes | people and automations |

- A `switch` replaces the upload of an automation or of Studio. If somebody pressed a button, it
  replaces the waiting picture of a person too, but not the upload that goes on.
- It does not wait until more changes, nor for a refresh of another display (`turns.py`). Several
  go one after the other, and none waits longer than a minute for another.
- What an automation asked for before the start is dropped, once the rule can show its dashboard. If
  a person or an automation sent something after it and that got there, the change is off, and the
  dashboard comes back with the next refresh.
- In a pause nothing starts and nothing returns on the display, but the rules run on. After it a
  change is `paced`.
- Another normal dashboard ends what runs, and so does a person who chooses the same one in Home
  Assistant. With `automatic` off the changes still go out, but not the content.
- After the start of Home Assistant what a trigger wants in a hurry goes out at once. Everything
  else waits the two minutes. A rule with an end that still runs then is sent once more.
- What runs on a display that is removed is forgotten. Its rules stay in the schedule.

`opendisplay_studio/end_display_rules` takes `device_id`, is for administrators only and ends all
that runs. The error is `display_unknown`. `subscribe_displays` has `running` for each display, null
or `kind`, `ruleId`, `dashboardId` and, if it has an end, `endsAt`. A message has only `kind` and
`endsAt`. `dashboard` there is still the normal one. After a send the panel says only which rule
runs and until when (`ruleText`), and not what comes next: an automation can go first, a send can
fail, and what a person sent stays at the end of the rule. After that end it names no rule until
news come, because an earlier one can run then. A short message is told there only while its picture
is known to be the last that got there (`lastDashboardId`), because it does not come back over one that a person sent. `isMessage`
(`short-messages.ts`) knows its ID in the panel.

**What comes later today.** `subscribe_displays` has `coming` for each display: `items` with the
changes after now and before the next midnight of Home Assistant, by time. Each has `at`, the
`dashboardId`, and as `cause` `rule`, `rule_ended`, `pause_ended`, or for a
[list](#lists-of-dashboards) `turn`, `next` or `previous`. A `rule` and a rule that moves the list
have the `ruleName`. `coming_changes.py` is pure and goes from moment to moment: the fixed times that
`ArmedRules` has armed, the ends of rules, the turns that are seen, and the end of a pause. At each
it asks the functions of `what_runs.py` and `dashboard_list.py` what is shown then, so there is no
second copy of the rules. `Plan` is what the owner knows, and `Display` what belongs to one display.

- A moment gives one line, and only if the dashboard changes. What starts and ends below something
  else counts, but is not told. A dashboard that cannot be shown is never promised.
- In a pause everything goes on unseen. Its end always is a line, unless there is too much to look
  at before it. The `dashboardId` is null if nothing is sent then: the normal dashboard cannot be
  shown, or `automatic` is off and no change waits. Without an end, or with one after today, there
  are no items.
- A message goes out only once, so the end of a pause over one has no dashboard if it is there. One
  without its text is gone after the next picture.
- With `automatic` off only what is sent is told, so the end of a rule can be left out. `_note_change`
  decides that as `RunningRules` does: what a person sent stays, unless a rule begins after it.
- `validUntil` is that midnight. After it the forecast says nothing, also not that nothing comes.
- They are the times at which a display should change. Uploads, sleep and the shortest interval can
  make a picture later.
- A step of a rule that is not urgent is told for when the rule fires, but its picture waits for the
  shortest interval since the last delivery, and the time of its turn counts from then. The forecast
  keeps what is on the display and since when (`_there_id`, `_delivered_at`), and what is still to
  arrive (`_picture_at`), apart from what should be shown. A picture that failed is not there. A
  rule in a hurry also speeds up a picture that waits, and nothing waits if nobody wants any more
  what is there (`nobody_wants`, which `RunningRules` uses too).
- A rule that has reached its limit now starts nothing until that hour is over, unless it only lasts
  longer. The panel is told when that begins. Unknown are other triggers, a limit that will be
  reached, and starts that are made up for.
- At most 30 items are told, and about 500 moments or 1000 starts looked at. With more, `isCut` is
  true.
- At one moment first rules end, then the next turn begins, and then rules start or move the list, in
  the order of the rules.
- The time of a turn counts from its arrival, and here an upload takes no time. What is there
  already, because a rule showed it or since before a pause, does not begin anew. So turns come
  later than told if uploads take long, and the panel hears of it at each arrival. The forecast also
  leaves out the five seconds before a paced picture, and that new content of a dashboard is a
  delivery too, after which the next picture waits. **By then a step of a rule can lead to another
  dashboard than was told**, because it counts from the one whose turn it is. Such an item has
  `isLikely`, as soon as the list went on from a turn whose arrival is only expected.
- Of a turn that has not arrived and is about to, the time counts from the next whole minute, or
  each news would have another time. That can be up to a minute too late. While an upload goes on
  the panel hears nothing new, so what it knows is late by that upload. If the display sleeps or
  fails, or has to wait, the turn ends as if nothing arrived, because the list goes on. It arrives
  with the next picture that is sent, for example after a rule.
- Of the turns in a row only three are told. The third has `inTurnUntil`: until then others follow.
  It is there only if a turn was left out, and it can end without another item, because a rule then
  keeps what is there. A rule that nobody sees does not end it. An entry that stays is told in any
  case. A list that goes round is not looked at turn by turn meanwhile, however short its turns
  are.
- The fixed times are ordered by the minute when a rule is armed, and are looked at only as far as
  the forecast goes (`moments_in`). Rules that move a list are left out if none is in use.
- For a display for which the calculation failed, `coming` is left out.

`coming_today.py` (`ComingToday`) works it out for an open panel, at each news and for as long as
that is open. It looks again at midnight, in another time zone, and every 15 minutes because the
clock can jump. Those looks tell something only if `coming` is another one.

`coming-changes.ts` puts it into words for `ods-display-coming` in the details and for the list of
displays, and works out no change itself. It leaves out what is over, says "about" for turns, and
"probably" for `isLikely`. "Nothing more today" is said only if `validUntil` is not before the
midnight of the reader. Without `coming` it says nothing at all.

In the panel, `display-schedules.ts` has the sentences about the usual dashboard, the next update
(`nextUpdateText`) and the rule that runs (`ruleText`, for the texts after a send). `shownText` in
`display-lists.ts` names what a display shows, for the list of displays. In a pause
`shownText` names what `lastDashboardId` says, or nothing. `MomentWatch` draws an element again when
a time in it is over. `ods-display-rules` lists the rules in the details of a display and turns them
off, deletes them or ends what runs. `display-rules.ts` is pure and has the sentences, the problems
and the keys of a rule that go back to the backend, which refuses all others. `rule-saves.ts` has
one `DisplaySaves` for each rule. A switch has a command of its own that changes only `enabled`. A
time that is over disappears without news. A `problem` or a kind of `show` that the panel does not
know gets a neutral sentence. All times there are on the clock of Home Assistant, as `until` is
(`serverClockOf`), and a hint says so if the reader has another. Without a usual dashboard that can
be shown, a sentence takes the place of the button that ends what runs.

`ods-rule-page` makes or edits one rule, inside `ods-settings-page`: the frame of a page below the
details of a display, with the way back, a title and one Save button. `ods-settings-displays` opens
and closes the page, asks before input is lost, and has the Escape key and the focus. The details
stay behind the page, hidden, so that what was typed there is kept. `rule-draft.ts` is pure and
holds only what the user changed, with what the rule had before. A save sends the rule as it was
told last with these changes, so what the page was told of somebody else stays, and it says so if it
would replace some of it, with the stored value beside that of the user. Of triggers it only says
that they were changed. A choice that no longer counts, because the rule has an end now or cannot
have one, stays there too and is told. A refusal about the dashboard is known by its code
(`DisplaySave.code`). One about the triggers stands at the picker with the words of Home Assistant
(`DisplaySave.words`, at most 300 characters) until the user changes them, saves again or leaves.
Without an answer the page stays open until the display has the rule as it was sent.

A new rule is a blank one (`newRule`) that has its ID from the start. Until the display has a rule
with that ID, the page sends `based_on: null`, so a second press never makes two. Its name follows
the chosen dashboard until the user writes one (`withSuggestedName`). The suggestion is no part of
what was typed or stored.

`ods-trigger-picker` shows Home Assistant's own `ha-selector` for triggers. That loads
`ha-selector-trigger` itself, but not its texts, which are those of the page `config`
(`hass.loadFragmentTranslation`). After 10 seconds without it the element says so, and still works
if it comes later. The picker gets the same objects as long as the triggers are the same, because
new ones would close what is open in it. They are copies, because it changes old triggers in place
to how they are written today. As long as a trigger is the same object there, nobody edited it, and
it is reported as it was given. It reports triggers that are not complete, and only a save checks
them. YAML that it cannot use it keeps to itself: it stops the event of the field (`value-changed`
with `isValid`). The element listens while that event goes in, and tells `triggers-unread` unless
the picker reports at once. Until it does or the field is gone, the page cannot save and asks before
it is left. `rule-triggers.ts` is pure and has the limits of the backend, except for the exact size.

`ods-trigger-shortcuts` stands above the picker once that is ready, and adds a time, a button, a
touch area or a swipe. `ods-trigger-picker` appends it to the objects that the picker has, so
nothing closes there, and reports it like a change in the picker. What is there already is not added
again. They are off while something is unread, and at 10 triggers. `display_buttons.py` finds the
event entities of the display. Its `pressType` is `press_start` with OpenDisplay from HACS. With the
one in Home Assistant it is `button_up`, so such a rule starts when the button is let go: that
integration writes the state of its entity once for all news of a message, so of a short press only
the end is seen, and after another button it tells no begin at all. `startNames` in
`rule-triggers.ts` knows both kinds of triggers again and those of touch, and has one phrase for all
others. `ods-choice-button` is the button with a list of choices, here and for a pause.

A display with touch also has `touchEntityId`, which is Studio's own event entity "Touch".
`touch-starts.ts` is pure. It has the areas of the saved dashboards that fit a display, and says
which area of a rule none of them has. The backend does not check that. The entity has the same key
on every display, so a copied rule gets the one of its new display. "Make a rule for it" opens the
settings with `area`, and `ods-settings-displays` finds the display or lets its list ask for it.

### Lists of dashboards

The normal dashboard of a display can be a list of dashboards that take turns. The panel cannot make
one yet. It is the key `list` of the schedule in `opendisplay_studio.schedules`, with 2 to 20
entries: `id`, `dashboardId` and `minutes` (1 to 10080, or null for one that stays). The same
dashboard may be there more than once. The list is in use while `dashboardId` is null. A single
dashboard can be chosen beside it, and then the list is kept but not used.

`dashboard_list.py` is pure. `place_at` says whose turn it is, from the list, an earlier **place**
and the clock. So nothing has to happen at each turn, and after a stop of Home Assistant the list
has gone on. `list_places.py` (`ListPlaces`, as `RunningRules.places`) keeps the place of each
display, `{entryId, since, hasArrived}`, as the key `place` beside `running` in
`opendisplay_studio.running`. `ScheduleStore.normal_dashboard_id` asks it, so all others only see
that the normal dashboard is another one.

- **The time of an entry counts from the arrival of its first picture**, or from when an integration
  that tells nothing accepted it, or when the same picture was there already. Until then it counts
  from when its turn was due. So the list also goes on while nothing arrives, because the display
  sleeps or cannot be reached, in a pause, or while a rule is shown. Turns that nobody saw are never
  made up for. If another picture arrives first, the time begins only when the shortest interval lets
  the dashboard go out.
- **The time stands still** while the first picture of a turn has not arrived and anybody sends to
  the display through Studio, or it only waits for other displays (`RunningRules.note_hold`).
  Otherwise uploads that take longer than a turn would leave out dashboards, always the same ones
  if their times fit. It goes on when that ends, however it ends. So a display that fails cannot
  stop the list. In a send to several displays each is free once its own upload is done. An upload
  that never ends counts for 15 minutes. So a dashboard is only left out if the display cannot be
  updated for a whole turn, or if others send their pictures more often than the shortest interval.
  What is held is not stored: after a restart of Home Assistant the time of an upload counts, and
  turns may have passed in it.
- An entry whose dashboard is deleted, a Draft, broken or of another size is passed over, and has no
  time of its own. If only one can be shown it stays. If none can, the place stays, and the display
  says what is wrong as for a single dashboard.
- The entry of now stays when the user changes the list, also at another place. If it is removed,
  the one that takes its place in the order follows. A new list, or one that is used again, begins
  with its first entry and ends the rules that run.
- With `automatic` off nothing moves on. When it is turned on, the entry of now gets its whole time.
- If the clock goes back, a time that lies ahead begins now. This is noticed at the next look, at
  most 15 minutes later.

**A turn** is a `paced` change of `due_changes.py` with `is_turn`. It is there as long as the entry
of now has not arrived. Other than for a change of a rule, a newer picture of a person or an
automation does not void it: that stays for the shortest interval, and then the turn follows. Only a
picture that somebody sent past Studio stays for the rest of the turn. This also holds for the
dashboard that returns after a rule: if another picture takes its place, it has its turn afterwards.
The turn goes out with the origin `turn` and the cause `turn`, or `chosen` if the user made the list
or chose the dashboard, or that of the rule that moved the list. It does not wait for the five
seconds of a refresh. The content of a dashboard is not refreshed if the next one would have to wait
because of that picture. This holds for each cause, but not for the first picture of an entry and
not after a failure.

A turn is nobody's choice, so a display that cannot be reached is not tried more often because of
it, and only the first failure is a warning in the log. The failures of a display are therefore in
one place, `DisplayRetries`, which `AutoRefresh` keeps for all its refreshers. Those of drawing
stay with the dashboard. A picture that arrives, a choice, a press, a pause, the return after a
rule, that the display was away, and saving the dashboard that is shown forget them. So does a
change of the settings of the display or of the Inklets. Saving another dashboard, such as the
normal one while a rule shows its own, does not. For a list any picture that arrives forgets them,
whoever sent it. A single dashboard is still tried again at its time after the picture of somebody
else.

The place is written 1 second after the user moved it. What follows from the clock is written at
most every 15 minutes, and at a normal stop. The timer that looks at the next end of a rule also
looks at the next turn.

**A rule that moves the list** (`show.move`) calls `RunningRules.start` like any other, but nothing
runs then. `ListPlaces.move` begins the turn of the entry beside the one of now, `entry_beside` in
`dashboard_list.py`. Entries that cannot be shown are passed over, and those with the dashboard of
now too, because whoever presses wants to see another one. If there is no other, the place stays and
nothing is sent, whatever the display shows. What an automation asked for goes on waiting. If
nothing at all can be shown, or no list is in use, nothing happens.

- All rules that run end, so the list answers at once. If the place stays, they end as if their time
  were over: the dashboard of the list comes back, but what a person sent since then stays.
- A press goes out at once, also in quiet hours. So does a rule that is urgent, and one that ends a
  rule whose dashboard the display may still show. Everything else is `paced`. After a press the
  next turn is an ordinary one again, also if the display never got what was pressed for.
- Each press counts, also while an upload goes on. The new one replaces the upload of the one
  before. The entry that is reached has its whole time from its arrival. If the
  display has its dashboard already, a press draws it again with the data of now.
- **One press never moves it twice.** The same rule moves a list at most once a second, for a
  trigger that fires at the begin and at the end, or two triggers for one press. A press can be
  longer than that, so `Steps` in `rule_triggers.py` leaves out how it goes on and ends. Makers have
  no common words for that, but they build them alike. `_told_by` finds the begin, the middle and
  the end by the parts of a word, as in `press_start`, `long_press` and `short_release`. Whether
  `press` is a begin or a whole press depends on whether the entity can tell of an end at all
  (`event_types`).
- What goes on or ends belongs to a press only while that is open: its begin was told, no end yet,
  and the last news of it is under 10 seconds old. Else it is a press of its own, because
  OpenDisplay tells only the end if another button was pressed before. Within a second after an end,
  a summary such as `single_push` belongs to it too. Known words are those of Home Assistant,
  OpenDisplay, Hue, Shelly, Matter, Lutron and HomematicIP.
- News that are told again and again, such as `touch_move` or `repeat`, are one press while they
  keep coming, also without a begin, if the entity can tell of an end.
- Buttons that tell no begin (HomematicIP, some of Matter): a new press within a second after the
  end of a long one is taken for a part of that, and does not count.
- Not covered: a button held for more than 10 seconds without any news, words of another kind
  (homee, Z-Wave JS), and a remote without an `event` entity whose trigger names no kind of press.
  There one press can move the list twice, unless the trigger names one kind of press.
- "Next" and "previous" count from the dashboard whose turn it is, also if its picture has not
  arrived yet. For example, if the display still shows A, but it is already the turn of B, "next"
  goes to C.
- An entity that comes back or goes away is no step, also for a sensor with a trigger for its state.
  Nor is a change of its attributes alone, unless the trigger names an attribute. A scene is
  `unknown` until it is activated for the first time, and that is a step.
  What was missed is never made up for, neither a fixed time nor a start that a limit kept back. In
  a pause nothing moves, also not after it.
- The limit for rules that fire too often refuses no step, because a remote without an entity cannot
  be told from an automation. It only takes the hurry from it. Presses do not count for it, nor what
  is `paced`, and the panel is told no `too_often`.
- The cause is `next` or `previous`, as long as the entry has not arrived. It is not stored, so
  after a restart it is `turn`. With `automatic` off a step goes out too, but one that has not
  arrived is lost at a restart.

A damaged entry is passed over, and a list that is no list is not used. The log says so. Both stay
in the file until the user stores another list, and the rest of the schedule works. With a damaged
place the list begins with its first entry. Other keys of an entry and of the place are kept.

`turn_too_short` refuses an entry that is shorter than the shortest interval in force. It is checked
only when the user changes the list or the interval, or uses the list again. A default that grows
later refuses nothing: the turns come late then. A list that is not in use does not stand in the way
of a longer interval.

The `select` of a display shows the dashboard of now, so its state changes with each turn. Choosing
one that is in the list goes to its next entry, ends the rules that run, and the turns go on from
there. Any other one takes the place of the list. The request of an automation for the usual
dashboard is void once the list has moved on. For the 24 hours of a display that cannot be updated,
a turn is no new choice. The problem report has only the number of entries (`listEntries`).

### Copying a schedule

`schedule_copies.py` copies the schedule of one display to another, after a review. In the
panel `ods-schedule-copy` shows it from the details of a display, and `schedule-copy.ts` puts it into
words. Two commands, both for administrators only, take `from_device_id`, `to_device_id` and, if the
user allows another shortest interval, `minimum_minutes`:

- `opendisplay_studio/review_schedule_copy` stores nothing and answers `{before, after, problems,
  notes, token}`. `before` (null without a schedule that can be used) and `after` have `schedule`
  and `rules` like a display of `subscribe_displays`. `after` has the IDs of the source.
- `opendisplay_studio/copy_display_schedule` also takes the `token` and answers `{schedule}`. The
  token is a digest of both stored entries, `after`, `problems`, `notes` and the shortest interval
  that counts. All is worked out again while the store holds its lock, so nobody confirms what was
  not shown. After a save without an answer a second try is `schedule_changed` if the first one
  worked. Only if the destination had the very same already, without a list or rules, it is copied
  again, which changes nothing.

Copied are the usual dashboard, the list (also one that is kept aside), the switch, the longest
interval, the quiet hours and all rules. Each turn and rule gets a new ID. The shortest interval of
the destination stays, and so does all that is in other files: margins, battery mark, pause and
sends.

- A **problem** refuses everything. It has a `code` and a `place`: `dashboard`, `list` with the
  `entryId`, or `rule` with `ruleId` and `ruleName`, and the `dashboardId` and `dashboardName` (null
  if it was deleted). The codes are `dashboard_unknown`, `dashboard_draft`, `dashboard_broken`,
  `display_size` (with `displaySize` and `pictureSize`), and `turn_too_short` (with `minutes` and
  `minimumMinutes`), which is checked only for a list in use. Rules that are off and a list that is
  kept aside count too.
- More rules or turns than a display can have are `invalid_schedule`. One turn that is left over
  from a list with damaged ones is copied, although nobody can save a list of one by hand.
- A **note** says what is not simply copied: `target_damaged` (the schedule that is replaced could
  not be used), `turns_left_out` with their `count`, `rule_left_out` (both are damaged in the
  source), `longest_raised` with `from` and `to` in minutes, `button_replaced` with the entity IDs
  `from` and `to`, and `source_named`. Those about a rule have `ruleId` and `ruleName`.
- `copied_triggers.py` puts the button or touch area of the destination in the place of the same one
  of the source, wherever a string is an entity ID or several with commas between them, in any case
  as Home Assistant takes them. Both OpenDisplay integrations end the `unique_id` of the same button
  alike, such as `button_0_1`. If the destination has none that is enabled, or a template or a
  trigger names a button or the display itself, that stays and the note is `source_named`. Other
  entities of the source are not mentioned.
- The errors are `display_unknown`, `display_unavailable` (its size is not known since the start),
  `same_display`, `no_schedule` (the source has no usual dashboard), `invalid_schedule` (also if
  that of the source is damaged), `schedule_changed`, `turn_too_short` (if nothing else is wrong),
  `copy_refused` and `save_unconfirmed`. The message of a refusal names each place, but no ID.

`RunningRules.start_over` ends what runs on the destination and lets the list begin with its first
dashboard, after the save and before anybody hears of the new schedule. It gets the rules of before,
so the store only ever has the old schedule or the new one. `ListPlaces` tells of another turn when
all follows from it.

Then it is as after the same choice by hand: nothing is left of what a rule or a press asked for
(`Change.is_of_rule`), the cause is `chosen`, and a pause holds. The first dashboard of a list waits
for the shortest interval, but not for the end of the quiet hours. If the display may still show
what is over, the new one waits for neither; that is the dashboard of a rule, not the usual one of
before. A copied rule with a fixed time and an end that would run now starts as if it had just been
saved.

### Automatic refreshing

`schedules.py` has what the user decides for each display: its normal dashboard or a
[list](#lists-of-dashboards) of them, whether Studio keeps it up to date, the shortest and the
longest interval, quiet hours, and its rules.
`schedule_store.py` stores that in `opendisplay_studio.schedules`, and nothing else of the
refreshing is stored. Its `normal_dashboard_id` is the one place that says what a display shows
without a rule.
`auto_refresh.py` has one `DisplayRefresher` for each display with the switch on or with
[a rule that runs](#rules). It begins two
minutes after the start of Home Assistant, because many entities come late, and ends with the config
entry.

For a [message](#rules) that is a `MessageRefresher`. It sends and tries again in the same way, but
draws a message instead of a dashboard. Nothing in that can change, so it is never refreshed, also
not on a display that is kept up to date. `async_send_picture` gets the ID twice: `dashboard` is for
the last sends, and `target_id` lets `is_overridden` stop a message that is over. A card and a
picture that is sent again have no `target_id`. New margins or another switch of the mark do not
send a message again. Its next attempt, if there is one, uses them. A message that lost its text in
a restart has no refresher. One under a rule or another message has none either, so nothing keeps
its text once it is over. It gets a new one when it comes back.

`refresh_rules.py` is pure and says when a display is **due**: five seconds after the first change
of an entity that its picture uses, at `next_change_at`, and at the longest interval after the last
drawing. A display is drawn at most once a minute, also if no pixel changes. A failure is tried
again after 1, 5, 15, 30 and then every 60 minutes. Whether a picture may go out then is up to
`send_rules.py`, as for every other send. So a refresh stores no request. Its display stays due, and
is drawn with the data of the moment in which it may go. Nothing waits longer than 15 minutes
without a look at the clock.

Every send reports to `auto_refresh.py`. If it was the saved dashboard of the display, whoever sent
it, the display is up to date and what waits for it is done. Another dashboard changes nothing: the
normal one comes back when something changed, or after the longest interval.

`refresh_entities.py` listens to the entities of the last picture. **No entity of OpenDisplay or
Studio that a send itself changes may make a display due**, or it would refresh for ever and empty
its battery. So of the entities of OpenDisplay only the SHT40 sensors, buttons and touch count, and
none of Studio. The others, such as "Last seen", battery, chip temperature and the image, are shown
at the next refresh. This is a list of what counts, so that a new entity is safe. Studio cannot know
what other entities follow: a template sensor or another integration that shows the battery, "Last
seen" or "Last update" can make the display due after each send, at the pace of the shortest
interval. An entity that is missing or `unavailable` counts after five minutes, one that is `unknown`
at once.

A refresh that has not ended after 15 minutes counts as a failure. The longer and longer waits after
failures leave the turns to the other displays when one display hangs each time. A picture for a
sleeping display that expires or gets lost is a failure too. One that another picture replaced is
not, so the picture of another sender stays until the next refresh.

The panel gets all of this with two commands, both for administrators only:

- `opendisplay_studio/subscribe_displays` sends `{displays: [...]}` now and at each change. Each has
  `deviceId`, `name`, `isLoaded`, `width` and `height` (null while not loaded), `power` (`external`,
  `battery` or `unknown`), `schedule` or null, `defaults` with `minimumMinutes` and
  `longestMinutes`, `limits` with what can be chosen (`hiddenShare` is the largest part of a side
  that the margins may take), `margins`, `rules`, `battery`, and `pending` or null. `battery` has
  `level`, `isLow` and `isMarkShown`, or is null without a sensor. It is told when it gets low or is
  charged, and only while it is low at each percent. `error` says why a stored schedule cannot be
  used, `marginsError` why stored margins do not count, and `lastDeliveredAt` when a picture last
  arrived. `lastDashboardId` says whose picture was sent last, if it got there. `dashboard` has the
  `id`, `name` and `state` of the normal dashboard: `ready`, `draft`, `broken`, `other_size` or
  `deleted`. The panel relies on it, because another browser may have made or renamed the dashboard.
  With a list it is the dashboard of now, and `turn` has the `entryId` and, if it ends, `endsAt`.
  `pending` has a `reason`, the `dashboardId`, and `sendAt` if a time is known. The request of an
  automation goes before a refresh. `pause` is null, or has the time `until` which the display is
  paused, null if the pause has no end. `buttons` has the `entityId`, `name` and `pressType` of each
  button of the display that is enabled, and is missing without any. `coming` is what
  [comes later today](#rules). The message has the `error` `schedules_unreadable` if the
  file with the schedules could not be read. No display has a schedule then, and none can be
  changed.
- `opendisplay_studio/set_display_schedule` takes `device_id` and any of `dashboardId`, `list`,
  `automatic`, `minimumMinutes` (1 to 1440), `longestMinutes` (5 to 10080) and `quietHours` (`from`
  and `to` as `HH:MM`). What is left out stays, and null means the default. If what is stored cannot
  be used, a change starts from the defaults. The first `dashboardId` or `list` turns `automatic` on
  unless the call says otherwise. An entry of `list` that has the `id` of a known one is that one,
  and any other gets an ID. Only new ones have to be Ready. The answer is `{schedule: {...}}`. The
  errors are `display_unknown`, `display_unavailable`, `display_size`, `dashboard_unknown`,
  `dashboard_draft`, `dashboard_broken`, `turn_too_short`, `invalid_schedule` and
  `save_unconfirmed`.

In the panel, `display-watch.ts` follows the first command for every element that needs it. It is a
`LiveWatch` (`live-watch.ts`), which asks again after a refusal and ends with its element.
`display-schedules.ts` is pure and says what the settings offer and which change is stored.
`schedule-changes.ts` shows a change before its answer. If one fails after its place in the panel is
gone, the page says so. `ods-settings-displays` shows a list of `ods-display-overview`, or
`ods-display-details` for the display that is open. It moves the focus between them and goes back to
the list if the open display goes away. A section with input that is not saved tells it with
`unsaved-input`, and the tab asks before the user leaves. `ods-settings` takes the `tab` to open
from outside. Its `deviceId` says which display is open when the settings open; a later change of it
does nothing. The other elements are `ods-update-offer` after a send and `ods-guide-updates` in the
guide.

`display-health.ts` decides which displays need attention, for the list and for the button in
`ods-gallery`. Both listen to `subscribe_display_health` with a `HealthWatch`, only while they are
shown. `KeptPictures` keeps the last pictures of the displays as long as the tab is open.

The `reason` is one of `minimum_interval`, `uploading`, `queued_picture`, `automation`,
`quiet_hours`, `paused`, `other_display`, `retry`, `starting`, `display_unavailable`,
`display_size`, `dashboard_missing`, `dashboard_draft` or `dashboard_broken`.

### Data of the display

An Inklet with `displayData` shows something about the display itself, such as Status strip its
battery and signal. A dashboard with one is compiled and drawn for each display of a send
(`_async_render_for_each` in `delivery.py`). Any other dashboard still has one compile for all.

`SharedReadings` keeps the time and all readings of the first compile for the next ones. The data of
a display has its ID in the key. So no source of an Inklet is asked twice in a send, unless its data
cannot be copied, or an upload that it waited for failed. Each compile gets copies, because a
renderer may change what it is given. Images, templates and the history of plots are read for each
display, so they can differ when something changes in between.

`DataResolver.request_display` asks the provider with the ID of the device, or with `NO_DISPLAY`
for a dashboard without one. This ID is never a dependency and is in no warning. Old data does not
stand in for a failed reading, because an old battery or time would look like a new one.
`display_status` takes its values from `DisplayBatteries` and `BluetoothContacts`, so a strip and
the mark of a low battery use the same rule, though not at the same moment. Previews, the list,
versions and the Media Source take the linked display. Only the preview follows the battery sensor.
An update by itself does not, because the sensor belongs to the display that the picture goes to.

A new time or signal alone sends nothing. The pixels decide, and `sending.py` knows no Inklet:

- Each `Delivery` keeps the data about the display that its picture was drawn with (`display_data`),
  in memory only. `SentPictures.current` returns the newest one if the display has it or gets it.
- `_async_render_for_each` then draws with `DataProvider.settled`, which puts the old time and signal
  into the new data. The same picture is compared as any other, and ends as `unchanged`. For another
  one it draws again with the data as it was read. So a send that is needed costs a second drawing.
- This is done for each Inklet. One that could not be drawn has nothing to compare and gets the new
  data, so that it can recover. The others beside it are still compared.
- `is_settled` marks a picture with an old time. It never goes out: if the upload that it waited for
  fails, the dashboard is read and drawn again first.

### Condition of a display

`display_battery.py` (`DisplayBatteries`) is the only place that says whether a battery is low: from
15 % down, until it is 20 % or more, because the number goes down during a send and up again after
it. It follows the battery sensor of each display since the start of Home Assistant, whoever asks.
`get` returns the `level` and `is_low`, or None for a display without that sensor. It is None for
one on a cable too, whose old sensor may still be registered. The level is None while it is not
known, also for a display that sends 0 mV because it cannot measure its battery. The sensor of
OpenDisplay shows that as 0 %. `is_low` then stays as it was, for a display that sleeps. What was
never known since the start is not low. `async_listen` tells of each change. Nothing of this is
stored.

`display_contacts.py` says when a display was last heard, and its signal, from Home Assistant's
Bluetooth. The sensors of OpenDisplay for them are turned off by default or missing. `bluetooth` is
only imported when it is loaded, because Studio also starts without it. Bluetooth forgets a display
that is silent for some minutes. Its signal is None then, and the last contact is the one that
OpenDisplay remembers. Right after a start Bluetooth has displays that the adapter only knows from
before, as if heard at that moment but with a signal of -127. That is no contact, and
`BluetoothContacts` notes it at the start of Studio, because OpenDisplay takes it for one later.

`display_readings.py` has the rest. What nobody knows is None. `is_reachable` is the sensor
"Connectivity" of OpenDisplay, and a display that is not loaded is not reachable. `capabilities` is
what the configuration of a loaded display says. `guarded_readings.py` keeps a display that cannot
be read from harming the others: its reading is None, and the reason is logged once. In all lists of
displays and for a send, one with a damaged configuration, for example without a panel or with a
size of 0, counts as not loaded: `isLoaded` is false in `subscribe_displays`, although the health can
still have `capabilities`. `_read_safely` in `devices.py` is the one place that decides so. It only
guards the reading, so that a mistake in Studio does not look like a damaged display, and logs the
kind of error once.

`followed_entities.py` finds an entity of OpenDisplay by its platform and the end of its unique ID,
also after it was renamed or turned off, and follows it.

`opendisplay_studio/subscribe_display_health`, for administrators only, sends
`{displays: [...], neverReached: [...]}` now and at each change. `neverReached` has the names of the
displays that are set up but have no device yet. Each of the others has:

| Field | Value |
|---|---|
| `deviceId` | As in `subscribe_displays` |
| `battery` | `{level, isLow}` with a `level` from 0 to 100 or null. Null with a cable, or without a battery sensor |
| `isReachable` | true, false or null. By Bluetooth only |
| `signal`, `lastContactAt` | dBm and a time, or null. A display that is silent keeps its last contact, without a signal |
| `firmware`, `model` | From the device of OpenDisplay, or null. They stay while it is not loaded |
| `capabilities` | Null while it is not loaded. Else `width`, `height`, `colors` (null if Studio does not know them), `power` as in `subscribe_displays`, `buttons` (their number), `hasTouch`, `hasLight`, `hasBuzzer`, `hasNfc`, `hasWifi` and `hasClimateSensor` (temperature or humidity). Null for what the version of the OpenDisplay library does not know. Width and height are null for a configuration without a panel |
| `lastConfirmed` | The last send that is known to have arrived, or null: `{sendId, at, dashboardId, dashboardName, picture, changedByOthersAt?}` |
| `lastHandedOver` | In the same form, a send that OpenDisplay took since without a word about its arrival, or null |
| `lastProblem` | The last send that failed or was dropped, or null. As in `subscribe_sends` |
| `waiting` | The send that OpenDisplay keeps for the sleeping display, or null. As in `subscribe_sends` |

`last_deliveries.py` makes the last four from the log of the sends. Each has a trap:

- `lastConfirmed` is never a picture that was only handed over (`unconfirmed`), so Home Assistant's
  own OpenDisplay never adds a new one. `at` is when it arrived. It does not say what the display
  shows: an upload that failed halfway may have left anything there. `changedByOthersAt` is there if
  a call of another sender named this display after the last picture of Studio got there. Nobody
  hears of a picture from the app on a phone, a call for a whole room does not say which displays it
  means, and a restart forgets it. `picture` is as in `subscribe_sends`, and `sent_picture` has the
  picture itself.
- `lastHandedOver` is there only while it is newer than `lastConfirmed`. The result `unconfirmed` is
  not enough for it: an upload that another one took the place of has it too, and so has a picture
  that waited until nobody knew any more. `Delivery.counts_from` tells them apart. That is not
  stored, so after a restart it is null until the next send.
- `lastProblem` ends with the next picture that arrives or is handed over, and when the display
  shows what is wanted already. A picture that waited and was given up after a newer one arrived is
  none, and neither is `replaced`, `cancelled` or `paused`.
- `waiting` can be older than the 20 sends of the log.

It is a command of its own, because `subscribe_displays` has many users and none of them needs this.
Signal and last contact are read once a minute, by a timer that ends with the subscription, and the
rest is told at once.

### Entities

`event.py` has an entity for the displays with [touch](#touch-areas) only. `select.py`, `button.py`
and `sensor.py` have one entity each and `switch.py` two for every display that OpenDisplay has set
up, also while it is not loaded. `display_entities.py` has what they share.
An entity is on the device of OpenDisplay only because its `device_entry` is set. `device_info`
would make that device one of Studio too, which Home Assistant no longer allows. Their unique ids
are `<device id>-dashboard`, `-send_now`, `-automatic_refreshing`, `-paused`, `-last_update`
and `-touch`.

They store nothing. Each reads the schedule, the pause, the dashboards and the deliveries again at
every change and writes a new state only if it shows something else. Home Assistant would keep the
entities of a removed display, so `async_remove_lost_entities` removes them, also at the start. It
looks one step after the change: Home Assistant itself has not told the entities yet before.

`origin_of` in `send_rules.py` says whether a person or an automation uses an entity. The send then
goes the same way as that of the action. Its request has `is_for_usual`: `is_overridden` drops it
when the display has another normal dashboard by then. `schedule_changes.py` checks and stores a
choice for the entities and for the panel. `dashboard_names.py` numbers equal names by the age of
all stored dashboards, so that an option means the same dashboard on each display.
`last_display_size` has the size for both the options and the check, also while a display is not
loaded.

An unload of the entry only pauses `PendingSends`, because Home Assistant loads Studio again by
itself after an entity was enabled. What waited goes on if the entry is back within a minute.

### The last sends

`send_log.py` keeps the last 20 sends of each display. `sending.py` feeds it, not its callers: an
entry begins with the drawing, and its end is noted in one place, in the task of the upload itself,
because the caller may be stopped before. A picture that waits for a sleeping display gets its
result from its own `Delivery`, so a late arrival never changes another entry. A send that has to
wait after the drawing is taken out again, since it begins anew later, and so is one whose drawing
the reload of Studio stopped. `log_refused` is for a request of an automation, an entity or, with
`send_to_displays`, a person that is refused before the drawing. The log only takes notes: an error
in it is logged and changes no send.

`send_history.py` is pure. It has the causes, results and reasons, puts sends in a row together that
did not change the display and are alike (`count`), and reads what was stored. A stored entry that
is damaged is left out, and the log of Home Assistant says so. While Home Assistant runs, the file
has only sends with a final result: after a crash nobody could tell whether an open one got to the
display. At a normal stop it gets the open ones too. The next start turns `queued` into `dropped`
with the reason `lost`, and `sending` into `failed` with `home_assistant_stopped`. Why a refresh
happens is worked out by `refresh_rules.py` (`why`).

The command `opendisplay_studio/subscribe_sends {device_id}`, for administrators only, sends
`{sends: [...]}` now and at each change, the newest first. For a display that Studio does not know,
the list is empty. Each has:

- `id`, which stays the same as long as the entry is there
- `at` and `endedAt`: when it began and when it ended (null while it is open). With a `count` above
  1 these are the first beginning and the last end.
- `dashboardId` and `dashboardName`, the name as it was then. Both are empty for the card with the
  four numbers. A test picture has no ID and the name `calibration_picture`. Else the ID is empty
  for a dashboard that was never saved, the name for one that was deleted while it waited.
- `cause`: `person`, `orientation_card`, `calibration_picture` (a test picture), `automation`, or
  for a refresh `entity`, `content_time`, `longest_interval`, `saved`, `margins`, `battery_mark`
  (the mark of a low battery was turned on or off), `reloaded` (the Inklets), `start`, `chosen`, `returned` (after another picture of Studio) or
  `retry`. `resent` is a person who sent an earlier picture again. `rule` and `rule_ended` are the
  start of a rule and the return after it or after a short message, `message` is such a message, and
  `next` and `previous` are a rule that moved the list.
  `detail` is the entity ID for `entity`, the time of the picture for `resent`, the name of the rule
  as it was then for the four of rules, else null.
- `result`: `sending` and `queued` are not final. The others are `delivered`, `unconfirmed`,
  `unchanged`, `replaced`, `dropped`, `failed`, `cancelled` and `paused`.
- `reason`, or null. For `unchanged`: `already_waiting`. For `dropped`: `expired`, `not_delivered`,
  `replaced` or `lost`. For `cancelled`: `home_assistant_stopped`. For `failed`, the key of the
  error that the user gets, such as `display_failed`, `upload_failed` or `display_size`, and
  `render_failed` if it could not be drawn. `REASONS` in `send_history.py` has them all.
- `words`: what OpenDisplay said, only with `display_failed`, without addresses and at most 200
  characters.
- `picture`: `kept`, `no_room`, `restarted` or null, see below. It is not in the file.

Up to three sends are always among the 20, however many follow (`SendHistory`): the last one that is
known to have arrived, one that was handed over since, and the last one that failed or was dropped
if the display got nothing since. What ends a problem is decided by the order in which things
happen, because a clock can go back. After a restart the stored order and times tell.

In the panel, only the details of the open display follow this command, with a `LiveWatch`.
`ods-last-sends` shows the sends, and `ods-display-pause` says whether a picture is still on its
way. `last-sends.ts` is pure, makes the sentences and sorts the sends by the time shown, while the
command tells them in the order in which they began. A cause, result or reason needs a type in
`types.ts` and a text in each `strings` file. One that the page does not know leaves a plain
sentence.

### The pictures of the last sends

`kept_pictures.py` keeps the picture of each send in the log, so that a person can look at it and
send it again. It is part of its `LoggedSend` and goes with it. The pictures can show private things:
Studio has them in memory only and never writes them to a file or a log, and the problem report has
only their number and size. If the user turns on the debug log of Home Assistant's WebSocket, that
has all answers, also the pictures.

All displays together have 16 MiB (`MAX_BYTES`). Equal pictures count once. Without room the oldest
go first, then those that wait for a sleeping display, and last what each display got last: the
newest confirmed picture, and one that was handed over since. A picture that is being uploaded is in
memory anyway. It counts from the end of the upload, so it can take the place of the one confirmed
before it. One entry stands for several sends in a row that had no effect, and has the picture of
the last of them.

`picture` in `subscribe_sends` says whether it can be sent again: `kept`, `no_room` if it gave way to
newer ones, `restarted` if Home Assistant was restarted since, and null if nothing was drawn. Two
commands for administrators take `device_id` and `send_id`:

- `opendisplay_studio/sent_picture` answers `{picture, rotation, digest, at}`: the PNG as a `data:`
  address, how far the dashboard turned it, its digest, and when it was sent first. That can be later
  than `at` of an entry that stands for several sends. With `small` the PNG is a copy of at most
  480 x 276, and the rest is the same. It is made of the kept one and not drawn anew, one at a time
  together with the pictures in the list of dashboards, so a render place stays free.
- `opendisplay_studio/resend_picture` also takes that `digest` and answers `{delivery, isReplaced}`
  like `send_to_device`.

The errors are `not_found`, `picture_gone` with `no_room` or `restarted` as the message, and
`send_failed`. `picture_changed` means that another failure came to the entry, with another picture
than the one that the user looked at.

`resending.py` draws nothing. It sends the same bytes with the settings of then, without those that
the installed OpenDisplay no longer offers. It is a send of a person: at once, also in a pause, which
goes on. A display that is not loaded, or needs a picture of another size (`display_changed`), is
refused, and that is an entry too. An old picture does not make the display up to date, and it must
not drop the request of an automation that waits with newer data for the same dashboard. So its
`Delivery` has the name of the dashboard but no ID. A `resent` entry is never put together with
another one.

In the panel, `ods-last-sends` opens `ods-sent-picture`, which needs only `hass`, the display and the
send. It loads the picture when it is opened, turns it back by `rotation` and sends it with the
`digest` of what is on the screen. `sent-picture.ts` is pure and has the problems and what can be done
then. What became of the picture comes from a `DeliveryWatch` of its own, and what follows it from
`afterSendText`, as after a send from the editor. The row that was opened stays in the list until the
focus leaves it, although newer sends push it out.

### A display that cannot be updated

`update_problems.py` (`UpdateProblems`) has a repair issue `cannot_update_<device ID>` for each
display that could not be updated for 24 hours. It hears the final result of each send from the log,
and from `DisplayRefresher` what is due but held back, and changes no send. It has no timer: each
failure is an occasion to look at the time. `send_failures.py` is pure. It has the reasons that
count as a failure with the text for each (`KINDS`), and two things for each display:

- `Failing`: the failures since a picture last got there. The first one begins the 24 hours.
- `Waiting`: how long pictures have waited for the sleeping display. If a newer one always replaces
  them, none expires, so 24 hours of that are a failure too. The time between a picture that was
  `lost` in a restart and the next one does not count, because nobody knows whether the display
  would have come for it. The picture of another sender ends the wait, and so does one whose end
  nobody told.

Only the time counts in which Studio ran and the display was not paused. It comes from
`monotonic()`, so a clock that jumps changes nothing. `DisplayClock` stands still in a pause. The
time on the wall is only for the text. If the next attempt begins after more than 24 such hours (8
days without refreshing), the count begins again. What was reported stays with refreshing, and ends
after the 8 days without.

Both are stored as `failing` and `waiting` beside the last sends of the display, with `quiet`, the
time since anybody tried. They hold seconds before the write and not times, so what passes until the
next start does not count. A crash loses what came after the last write. At the start the issues are
made again from it, because Home Assistant keeps none that is not persistent. While a display is
held back, the file is written once an hour, or when more than these times is new.

A failure that began before the last delivery is no failure. What ends one is a delivery that counts
for the interval, or a picture that the display shows already.

### What a picture may read

`async_render_dashboard` and `async_compile_dashboard` take an `access`
([`outside_access.py`](custom_components/opendisplay_studio/outside_access.py)). Every picture today
has `FULL`. The two others are for proposals of assistants (roadmap 22.1). `assistant_check.py`
uses the check, and nothing uses the review yet. They go through the same code and the same render
places. A check has to start with `async_render_dashboard` in `delivery.py`: only that has the
limits on time and render places, and tells an error that ends the check by its type.
`async_compile_dashboard` alone has neither.

| | `NOTHING`, the check | `WITHOUT_WEB`, the review |
|---|---|---|
| Web addresses of pictures | gray box | gray box |
| Other pictures | gray box | loaded |
| Templates | only parsed, the stored value beside them is drawn | evaluated |
| Entities of [bindings](#bindings) | not looked up, the stored value beside them is drawn, also of what a condition hides | used |
| Data of Inklets | an example of `states.yml`, or else every source is missing; no provider is asked | real |
| Plots | made-up values, the recorder is not asked | real |
| Battery mark, frame of the display | left out | as in a preview |

- `unchecked` of the result names what was left out: in `fields` those with a template or a binding,
  and in `pictures` the pictures. The review gets each address that was not loaded, also one from a
  template or from the code of an Inklet. The check gets only the element, because an address can
  hold a password.
- A check does not warn of a binding to a missing entity, because that tells what the home has.
- Without the web means that Studio loads no web address of the dashboard. A `camera` or `image`
  entity is asked for its picture as in a preview, and Home Assistant may fetch that from the web.
- A check never compiles a template. Jinja calculates constants while it compiles, and that runs
  filters of Home Assistant that read a state. Names of filters and tests are only looked up.
- A check may pass on `warnings`, `item_bounds` and `unchecked`. They do not depend on a state, the
  recorder or a picture of the home. Errors are told by their type, because a message can quote a
  value. The elements and the picture have the texts that are stored in the dashboard.
- The log is not part of that answer. Studio writes a failure of a check only at debug level, but
  the renderer writes its own errors to the log of Home Assistant, with their text.
- `without_values_of_home` in `expressions.py` is the one place that leaves out what follows the
  home. All pictures pass `PictureGate` before anything is loaded, and the renderer gets no session.
- A media source counts as the web unless it is a file of the home (`OUTSIDE_MEDIA` in
  `images.py`). Resolving another one can already send its address. The list of web addresses at an
  import uses the same rule. A text to be spoken and a dashboard of Studio are never resolved,
  wherever the address comes from: `images.py` refuses the sources in `NO_PICTURE_SOURCES`.

### AI assistants

One switch, `assistants` in the options of the config entry, off by default. `config_flow.py` has its
page. `assistant_access.py` follows it without a reload: it registers the API `opendisplay_studio`
with `homeassistant.helpers.llm`, and unregisters it when the switch goes off or an unload of the
entry begins, also one that then fails. Home Assistant may offer each registered API to all clients
of its MCP Server, so off means not registered. Until the switch is on, neither `assistant_api.py`
nor anything of `helpers.llm` is loaded. The overview in the settings only tells the state of the
switch (`assistant_access`).

- Each call of a tool asks `async_refusal` before the work and once more before the answer goes out,
  because a chat keeps its tools after the switch went off, also while one of them works. Only an
  active administrator gets an answer. A voice device names no user, and the users of Home Assistant
  itself, such as that of the Supervisor, are no persons.
- An assistant that still has Studio selected after that cannot answer at all, because Home Assistant
  then refuses all of its tools. The page with the switch says so.
- Six of the eight tools only read. The two others keep a proposal, which nothing but the panel can
  apply. An answer goes to the provider of the assistant. In `assistant_tools.py` are
  `list_displays`, `list_dashboards` and `read_dashboard`. Both lists have only ids, names, sizes,
  palettes, the mode, the status and whether OpenDisplay has loaded a display.
- `assistant_elements.py` has `list_elements` and `describe_elements`. They read the loaded packages
  and the definitions of the primitives at each call and have no list of their own, so a new package
  or field is in the next answer. A broken package is in neither, nor is one whose type is longer
  than a dashboard can store. The 8 types that one call may describe fit 32 KB, whichever of Studio
  they are. An answer that is larger is refused.
- With the type `format`, `describe_elements` tells what all dashboards have in common
  (`assistant_format.py`): the frame, containers, the grid of a Basic dashboard, palettes, layout
  rules, limits and one example. Each number and each choice is a constant or a definition that the
  validators use too. `tests/test_assistant_format.py` tries each limit with the real validator, so
  a new limit needs an entry there. Only the sentences are written by hand.
- `write_yaml` in `assistant_yaml.py` writes what `read_dashboard` gives, so that `read_yaml` and
  PyYAML get the same values from it. `read_yaml` is for proposals. It
  reads YAML 1.2 as the editor does (`dashboard-yaml.ts`), and `tests/fixtures/dashboard_yaml.json`
  has cases that both have to read the same. A few rare texts can still differ (`KNOWN-ISSUES.md`), and the validators check the
  result. It refuses more than 65,536 characters, more than 50 levels, and some things that the
  editor reads: a tab after a value, infinite numbers, a name for a reference (`&`) that nothing
  uses, and, unless written as an escape, control characters, the byte order mark and any end of a
  line but LF and CRLF. A refusal has a code, a sentence and usually a line, but nothing of the text.
- An Inklet of somebody else is marked with `builtin: false`. The texts of its definition go through
  the same rule as those of a dashboard. The texts of Studio are given as they are.
- `read_dashboard` gives the design as an export has it, as YAML, up to 32 KB for the whole answer.
  A longer one is refused and never cut. The pictures inside a design are taken out first. If it is
  still above 128 KB, it is not even looked through. The rest runs in a thread. For a broken
  dashboard the reason is not told, because it can quote a value.
- The user shares the saved design: its texts, names, templates as they are written, bindings, and
  the ids of the entities in it, also of those not shared under "Voice assistants". No template is
  evaluated, and no value of an entity is in any answer.
- `assistant_hiding.py` puts `(hidden)` in place of a text or a template in which it recognizes a
  secret (`_SECRET`), as a whole, and the answer lists these places. A secret is the content of a
  picture, a web address or another one with a host and a path or port, an IP or Bluetooth address,
  a password, a user name or a token beside its name, a login before a host, or something in the
  usual form of a token. A name without scheme, port and path (`nas.local`), an e-mail address, a
  phone number and a secret in an ordinary sentence are shown. Names in the lists follow the same
  rule, and the lists are sorted by what is shown.
- Of an Inklet, a text setting is hidden too if its selector is for a password or its key says that
  it is a secret, such as `apiKey`. So is what a data source gets (the id of a source, or a field
  with `data`, or a text that a parameter of it refers to) unless it is an entity, because only that
  source knows what it means. Of an Inklet that is not installed, no source and no option is shown.
- `find_entities` gives only entities that are shared. `is_shared` only reads the choice that Home
  Assistant has stored. It does not use `async_should_expose`, which stores the default of Home
  Assistant for an entity without a choice. Such an entity counts as not shared, and the page
  "Expose" does not list it either. There are few: Assist (`conversation`) stores a choice for each
  entity when Home Assistant starts and when a new one appears.
- `find_entities` (`assistant_entities.py`) asks first what is shared and then searches only the
  texts that the answer shows, so it finds nothing by a hidden name or area. `more` counts only what
  was found, the order is that of the shown names, and each answer has the same sentence on how to
  share more. Of a state it reads the name, the unit and the device class.
- Proposals wait in `Proposals` (`assistant_proposals.py`), in memory and apart from the dashboards,
  so no store, schedule or Media Source knows of them. There are at most 10, and 3 for one dashboard.
  A new one is refused then, and none is pushed out. A correction takes the place of its proposal,
  if it is for the same dashboard, and raises its `revision`. They are gone after 7 days, a restart,
  when the switch goes off, and when an unload of the entry begins. A call that has begun before
  that keeps nothing, even if the switch is on again.
- The prompt (`assistant_api.py`) only tells the order of the steps and that the user decides. The
  rules are in the descriptions of the tools, because some programs do not show the prompt.
- `propose_dashboard` (`assistant_proposing.py`) validates as the Code view does (`prepare_new` with
  `open_mode`), so an unknown setting is refused, `status` and `deviceId` too. Studio adds the
  status Draft and the size, colors and link of `display_id`. The first thing that is wrong is told,
  and then nothing is kept.
- Each entity that Studio can read in a proposal has to be shared, also in a template or a binding.
  One that does not exist gets the same refusal. A web address is a warning, because the user has to
  allow it. Nothing is evaluated or fetched. A warning names elements by their ids and does not repeat
  the address. An error quotes a name, but as a whole it is `(hidden)` if it has a secret.
- The guards for privacy are few on purpose, because the user reviews each proposal. Nothing protects
  against guessing, and nobody is told of an entity that Studio cannot read (`KNOWN-ISSUES.md`).
- Before a proposal is kept, `assistant_check.py` draws it with `Access.NOTHING`
  ([What a picture may read](#what-a-picture-may-read)) and throws the picture away. The answer has
  the warnings, `positions` and `not_checked`, with the ids of the elements but not their names.
  `positions` has the bounds before anything is turned. What is not laid out has none, such as a
  hidden child of an automatic container. `not_checked` has the fields with a template or a binding,
  and `picture` for each element with a picture that a gray box stood for in the drawing.
- `assistant_changes.py` applies the operations of an assistant to a copy of a design, one after the
  other and all or none: `set`, `add`, `remove` and `dashboard`. It finds what an operation itself
  can get wrong, such as an unknown id, and names the operation by its number. The result is not
  validated there, because an operation in between may leave something invalid, as when two Inklets
  of a Basic dashboard swap their regions. A moved element keeps its `x` and `y`, which then count
  from its new container. `set` and `clear` refuse what other fields depend on: the type and the
  version of an Inklet, and `grouped`.
- `propose_changes` (`assistant_proposing.py`) proposes such operations for a saved dashboard. It
  needs the `version` that is saved now, and otherwise says to read the dashboard again. The result
  is checked as a new dashboard is. Only entities that the saved dashboard does not name have to be
  shared, and only what is new in it is a warning.
  It is compared by dashboard, so an element can be moved or copied. A web address is compared with
  what it is used for, because a text that is only shown can be an address that an Image loads.
- The check draws the whole result but tells only of elements that were added, set or moved, with all
  in them, or of all after a change of the grid.
- Directly before the proposal is kept, the version of the saved dashboard is compared again.
- The proposal keeps the saved dashboard and the operations (`Change`), so that they can be applied
  again to newer work.
- The user reviews with the commands in `websocket_proposals.py`. `subscribe_proposals` lists what
  waits, `review_proposal` tells what one would change, and `discard_proposal` forgets it. None of
  them saves: the panel takes the `dashboard` of a review as unsaved work. `discard_proposal` names
  the `revision` that the user saw, so one that was corrected meanwhile still waits.
- `review_proposal` (`proposal_review.py`) applies the operations to the dashboard that it is given,
  the work of the user as it is now, and `before` is that work. An operation that is not possible any
  more is left out and named in `failed`, with each later one about an element that it would add. If
  the saved dashboard is gone or broken, or the result is not valid, `canApply` is false. Then
  `before` is the version that the assistant read, which can be older. Whether entities are shared
  is not checked again, because the user may use all of them.
- `changes` compares both dashboards field by field, without a list of fields, so a new setting has a
  line without any work. The backend sends paths and values, and the sentences are for the panel.
- `preview_sending` with `without_web` draws with `Access.WITHOUT_WEB`, for the picture of a proposal
  whose web addresses the user has not allowed yet.
- In the panel, `ProposalDesk` (`proposal-desk.ts`) knows what waits and the open review. The dialog
  lies over the editor, so a review is always about the work in there, or over the gallery if the
  dashboard is new, gone, broken or not known to the panel. Then there is no Apply. If the proposal
  or that work changes, it asks for the review again. It also does so directly before Apply or a
  Draft, because no subscription tells of a save somewhere else. `savedAt` in the review is the
  version that is stored. If the answer is another one, the user gets that and decides again. Apply
  takes the way of the YAML tab: the same question about web addresses, one undo step and no save. A
  separate Draft and a new dashboard take the way of an import.
- `takeProposal` in the panel sets `assistantChanges: true` in the dashboard, so undo takes it away.
  A save stores it. The store gives out dashboards without it, so the next save has none. Only
  `list_versions` tells it, of the version in use and of each earlier one. A save that changes
  nothing leaves it as it was, and going back to a version brings its mark back. It is no content,
  and copies, files and the YAML tab do not have it. Only the export of a broken dashboard can, as
  it is the record as it is stored.
- Before a dashboard with the mark is saved as Ready, `assistant-save.ts` reads the displays once,
  for at most 3 seconds, and names those that show it: as the usual one, in their list, or by a rule
  that is on. The answer counts only for the dashboard as it was then. Overwriting a newer version
  has a question of its own.
- All assistants together have one check at a time, for at most 40 seconds with waiting. After it was
  stopped, the old drawing can hold its render place until it ends. If a check does not finish or
  fails, the proposal is kept with a warning. If the answer would be too large, it leaves out first
  `positions` and `not_checked`, then also the warnings of the check, and says so.
- `StudioTool` checks who asks and turns errors into answers. A `ReadingTool` also tells assistants
  that it only reads, so a tool that keeps something must not be one.
- An error of a tool is logged with its type and place only, because its message can quote a value.
- A refusal is an answer with a code and a sentence. An error that a tool raises would end the chat.
- No file may be named `llm.py`: Home Assistant would add its tools to Assist.

### Deliveries

`sent_pictures.py` also keeps the newest picture sent to each display and the one that OpenDisplay
from HACS still holds for a sleeping display, each as a `Delivery` (`delivery_record.py`) with its
status. `delivery_news.py` follows a waiting one: it matches the events of OpenDisplay by the time
at which the picture was queued, and compares the "Update pending" sensor, or the image entity, and
the loaded entry to notice what comes without an event. It only listens. Its timer and its listener
for the entity end with the wait. The command `opendisplay_studio/subscribe_delivery`
(`websocket_delivery.py`) tells the panel the newest picture for a display and the waiting ones, now
and at each change. `ended` has one whose wait ended just now. The command `send_to_device` answers
the state of its own picture as `delivery`, or that of the newest one if a later request replaced
it. `isReplaced` is always there and tells which, because both can be of the same dashboard. The
command `send_to_displays` takes the open dashboard and one or more `device_ids`. It draws once, as
the action does, and answers `results` with one entry for each display in that order: `delivery` and
`isReplaced`, or `error`. A display that fails never fails the command. Nothing of this is stored:
OpenDisplay forgets its queue in a restart too.

In the panel, `delivery-watch.ts` subscribes for the display of the open dashboard. It pauses while
the panel is off the page, in the list of dashboards and in the settings, and subscribes anew after
a lost connection. `delivery-status.ts` decides with pure functions what to say: the answer
to a send first, then what waits, then how the last wait ended. `ods-delivery-status.ts` shows it.
`display-deliveries.ts` owns that watch, and one more for each other display from a send to it until
its line is closed or the dashboard is left. `ods-delivery-lines.ts` shows those with the name of
each display. `send-targets.ts` decides which displays `ods-send-button.ts` offers.

A compiled dashboard also knows when its content goes out of date (`next_change_at`).
After the sources are read, each provider is asked about its value, and after an Inklet is
drawn, its package is asked in the same thread. `next_change.py` contains whatever they
raise or return. The earliest time of the Inklets on the display is in the answer of the
action. What a template shows does not count.

The command `opendisplay_studio/preview_sending` shows that picture before it is sent. It
takes a dashboard, saved or not, stores and sends nothing, and answers `imageUrl` and the
names of the Inklets without a source as `sourcePrompts`. It draws in the same way as a
send, but upright: the rotation of the dashboard is not applied. `compose_preview` is
only for the editor, because it adds a margin and example data.

The command `opendisplay_studio/dashboard_picture` gives a card of the list its picture. It takes a
`dashboard_id` and answers `picture`, a small PNG as a `data:` address or null, `display` with the
`width`, `height` and `rotation` it was drawn for, and `isCurrent`. The panel ignores a picture for
another display than the one it knows. With `draw` it first draws the saved dashboard through
`async_render_dashboard`, unless the picture is current: of the saved version, drawn with the loaded
widgets, the margins and the mark of a low battery of now, less than five minutes ago.
`thumbnails.py` keeps the pictures in memory only, at most 8 MB, and apart from the `RenderCache`,
where a long list would drop the pictures that displays are about to fetch. It draws one at a time,
so at least one of the two render places stays free for editors and displays. In the panel,
`dashboard-pictures.ts` asks for the cards on the screen and stops when the list is left.

Starter dashboards are ordinary dashboard files in `starters/`, in English, with named
slots instead of entities. `starters/index.json` has their order, icons and descriptions
and, for one that needs it, the smallest display. `starters/translations/` has all texts
in the other languages. `starters.py` reads them outside the event loop, checks each as
an import would, and keeps them until the Inklets are loaded again. One that is broken
is logged and left out, and a broken text falls back to English. A starter suits a
display only with the built-in Inklets it is made of. The command
`opendisplay_studio/list_starters` returns those, each with its file for this display
and language. `read_dashboard_file` then asks for the slots and fills them, as for a
file of the user, so there is no second import path. `starters/pictures/` has a picture of
each, drawn once by `scripts/starter_pictures.py`, so that offering them draws nothing. In
the panel, `ods-starter-picker` shows them and `starters.ts` asks for them, ignores late
answers and makes an unsaved dashboard of a starter and the chosen entities.

The guided start puts these parts in order. `guide.ts` has its steps, buttons and what is kept
as pure functions. `guide-session.ts` does the work between them for `ods-app` and holds the one
confirmation, `sendFirstDashboard`, which stores the dashboard and then sends what was stored.
`ods-guide-dialog` shows the display picker, the starters, the entity step of the import and
the picture of `preview_sending`, and decides nothing itself.

`StudioWidth` measures Studio itself, not the window, and `ods-app` passes the result down. Below
900 px `ods-panel-sheet` puts the panels it gets into one sheet over a bar with tabs. They are the
same elements at every width, so what is typed or searched in them stays. It also measures the room
that the sheet leaves for the canvas. `canvas-bars.ts` finds the places of the bars over it and what
a fitted view leaves free for them, and `hint-place.ts` the place for the hints.

The frontend receives the PNG, generated YAML, authoritative item bounds,
warnings, and timings. The YAML is written only for this preview. The editing
overlay uses those bounds for selection and only applies an optimistic local
position while a pointer gesture is active.

Rendering is protected by a bounded semaphore with two places, for all previews, sends, thumbnails
and Media Source requests together. Each calculation of a picture takes one place for itself: the
automatic layouts, the primitives, each Inklet, each placeholder, the drawing with its encoding, and
the thumbnail (`OdlRenderService.async_run_job`). They are served in order, so a dashboard with many
Inklets lets other pictures go on in between. No job starts another one and waits for it, because
both places could be taken by such jobs. Providers, the recorder and the loading of pictures need no
place.

An Inklet is code of others and may never return. A thread cannot be stopped, so an Inklet that
still draws after 30 seconds (`OdlRenderService.async_run_limited`) loses its place but goes on. It
gets the placeholder of a failed Inklet, and its code is not run again, on any dashboard, before
that run ends. `hanging_runs.py` remembers this by a hash of the code (the folder name for a
built-in), so a reload of the packages lets it run again only when its code changed. The log names
it once. The threads are those that all of Home Assistant shares, 64 at most, so there is a second
bound: while four different Inklets hang, no Inklet is run at all, and changed code counts as another
Inklet. That makes eight such threads at most. Everything but Inklets is still drawn then.
`late_notice.py` measures the time from the moment the thread begins, not while a job waits for its
place.

A pasted SVG drawing is turned into a PNG by `resvg-py`, in a short process of its own
(`svg_drawings.py` starts `svg_helper.py`). Studio never imports that library, because it would hold
up all of Home Assistant. The process takes one of the two render places.

`svg_pictures.py` exchanges each Image whose address holds an SVG (`data:image/svg+xml`) for the same
Image with a PNG, before the pictures are loaded. From there on it is treated as a photo. The PNG has
the size that the frame needs, with 4 million pixels at most, so its edges stay sharp. The drawing is
cleaned again each time, because a file or a template can bring one that was never cleaned. One that
is refused or fails becomes a gray box with a warning, which never quotes it, and the rest is drawn.
The Code view has the PNG too, because ODL knows no SVG.

`check_drawing {text, left}` (`websocket_images.py`, administrators only) is for a drawing that is
pasted. It cleans it, draws it once with at most 640 px and stores nothing. The answer has the
address for the Image, a PNG to show, the size and what was left out. The code of a refusal is
`drawing_` with the reason, `image_too_large`, or `image_failed` for an unexpected failure, and
`svg-drawing.ts` has the sentences. The panel never shows the SVG itself, and sends none that is too
long.

About the process:

- It gets no environment, and after it has loaded the library it can open no file and no connection.
  It has 256 MB of memory. A system that refuses one of these limits draws no SVG at all.
- It may take 10 seconds to start and then 2 seconds to draw. After that it is ended, also when Home
  Assistant stops. If the request is cancelled, it goes on for that time, and its picture is kept.
- What it writes is read up to the size of the raw pixels, and only a PNG that fits counts.
- The PNGs are kept in memory only, 64 and 8 MB at most, and a failure for 10 minutes. A failure has
  one of three reasons and nothing of the drawing, so none gets into the log.
- However many ask for the same drawing, it is made once and takes one place.
- Home Assistant does not load Studio if it cannot install `resvg-py`, as with every requirement. If
  the library is broken or missing afterwards, everything but these drawings works.

Timings cover queue wait, data resolution, compilation, ODL rendering, PNG encoding, and the
complete pipeline. No separate Renderer App or browser process is involved.
