# Known issues

This file lists known limits and defects that we accept.
Append each entry at the end in the same change that accepts it.
Coding agents append without reading this file unless asked to read it.
Use the first entry as a pattern. Give a reason with `Accepted:` or a roadmap step with `Planned:`.

## A broken dashboard export will not import
Exporting a broken dashboard saves the original record. Try restoring an earlier version.
Accepted: Import expects a dashboard file with a format and version.
Since: 13.1

## A dashboard can have fewer than ten earlier versions
Large dashboards reach the storage limit sooner. Export a copy before major edits.
Accepted: Studio keeps up to 5 MB per dashboard and always keeps the latest saved copy.
Since: 13.8

## An old Basic dashboard opens in Advanced
Version 1 files keep widget positions but lose the grid. Export again from the original if possible.
Accepted: The old file format did not store the grid.
Since: 16.2

## Import skips the choice of entities for large files
This happens above 200 entities or 524,288 characters of distinct templates.
Check the entities in the imported draft before sending.
Accepted: Finding and reviewing every reference can take too long.
Since: 16.4

## Import can drop a misspelled setting without warning
A file can import even when Studio ignores an unknown field. Check edits in the YAML tab first.
Accepted: Only Apply in the YAML tab checks for unknown settings.
Since: 19.11

## Studio refuses YAML that reuses a value with an alias
Even a single reference such as `*color` fails. Write the value in each place.
Accepted: Repeated references can expand a small file into too much data.
Since: 19.10

## Text can wrap differently after switching to Absolute
This can affect multicolored text and small frames. Check the named elements or undo the change.
Accepted: Fixed positions and sizes cannot reproduce every automatic layout.
Since: L5.1c

## Mixed text colors can stay unchanged when you switch displays
Studio can leave a shade such as `[half_red]` in colored text. Replace it by hand if needed.
Accepted: Studio only maps colors found in a display palette.
Since: 16.7b

## A vertical line can turn sideways when you shorten it
Dragging a thin line down to one pixel can join its ends. Undo and leave two pixels.
Accepted: The editor moves one end sideways to keep the endpoints apart.
Since: 2026-12-26

## Same width can use the previous width of a text
After typing, wait for the preview to update before choosing Same width.
Accepted: Studio uses the most recent measurement from the preview.
Since: 19.1

## Keyboard focus can disappear after arranging elements
Pressing Enter can disable the button you just used. Press Tab to find the next control.
Accepted: A disabled button cannot keep keyboard focus.
Since: 19.1

## Leaving through the Home Assistant sidebar can lose edits
Switching panels can close the editor without asking. Apply YAML changes and save before leaving.
Accepted: The browser warns when the page closes, but switching panels can keep the page open.
Since: 19.11

## A new preview can miss a sensor change
A value that changes while the first preview loads can stay out of date. Reopen the dashboard.
Accepted: Studio learns which entities to watch from the preview it receives.
Since: 2026-12-26

## A removed entity can stay visible on a display
This can happen if the entity disappears during the first automatic update. Send again.
Accepted: Studio checks for missed changes using only entities that still exist.
Since: 2026-12-26

## A widget can show yesterday’s data
If a source fails, look for the clock on a built-in widget. Check the source before relying on it.
Accepted: Studio can reuse the last successful reading for up to 24 hours.
Since: 13.3

## A chart can show old totals after a refresh
Studio can reuse the same long-term statistics for five minutes. Check again after that.
Accepted: Studio reuses recent answers to reduce work for the recorder.
Since: 18.7

## A widget update can leave a dashboard marked as broken
If an update removes a setting, restore a compatible package or ask its author for a fix.
See [Limits and known gaps](docs/inklet-spec.md#limits-and-known-gaps) for widget authors.
Accepted: Studio keeps the dashboard intact when a package cannot convert it.
Since: 8.3.4

## Reloading widgets can take a minute every time
A package that hangs while loading can delay every reload. Fix or remove it and restart.
Accepted: Studio stops waiting after 60 seconds but cannot stop the thread running the package.
Since: 20.1a

## Home Assistant can freeze during a widget update
This can happen when a widget gets stuck converting old settings.
Remove the faulty package before restarting Home Assistant.
Planned: 20.4
Since: 8.3.4

## An automation can skip a picture the display no longer shows
Studio can miss an upload from a phone or one that takes over five minutes in Home Assistant.
Send from the editor or set `force: true` on the action.
Accepted: Studio cannot track every outside upload.
Since: 14.3

## An unchanged picture can go out again
This can happen after a restart, soon after another sender, or with the HACS image entity off.
Keep the display’s image entity enabled if you use OpenDisplay from HACS.
Accepted: Studio sends again when it cannot tell which picture is on the display.
Since: 14.3

## A send can stay unconfirmed even when the picture arrives
The OpenDisplay integration built into Home Assistant does not confirm delivery.
Check the display before trying again.
Accepted: Studio starts the interval when OpenDisplay accepts the request.
Since: 14.2

## A picture can arrive after its queue expires
A sleeping display can start a transfer just before the deadline. Check the last sends.
Accepted: The expiry time limits the wait in the queue. A transfer can finish later.
Since: 14.7

## Only the last waiting automation may run
If several calls have to wait for the same display, the latest replaces earlier ones.
A Home Assistant restart clears the wait. Check the display and send again if needed.
Accepted: Studio keeps one pending request per display in memory.
Since: 15.1

## A forced send can still wait
The send action follows the shortest interval even from Developer Tools. Use the editor to send now.
Accepted: Force skips the picture comparison. The action still counts as an automation.
Since: 15.1

## A script can send during a pause
A script you start or a program using its own token can operate Send now as a person.
Use the send dashboard action to respect pauses and the shortest interval.
Accepted: Home Assistant can give these calls the same user context as a manual press.
Since: 15.4

## Pausing updates can still let a queued picture through
A picture already handed to OpenDisplay can arrive during a pause. Check for waiting pictures first.
Accepted: Studio can stop new sends but cannot recall one already handed over.
Since: 15.9a

## A paused display can still give an error
The send action can fail if the display is missing or the dashboard has the wrong size.
Check the connection and dashboard size before calling the action.
Accepted: Studio checks the destination before it checks the pause.
Since: 15.9a

## An automation can change the display during quiet hours
Use Pause updates to stop automation sends through Studio as well.
Accepted: Quiet hours apply only to automatic content refreshes.
Since: 15.1

## Battery readings can lag or cause repeated updates
Studio waits for the next refresh to show a battery change. A template sensor can trigger a loop.
Use the display’s own battery entity directly.
Accepted: Studio filters changes caused by sends but cannot trace them through other sensors.
Since: 15.1

## The low battery mark can cover part of a dashboard
At 15% or less the mark appears over the top right corner on the next update.
Leave space there or turn off Show when the battery is low in the display settings.
Accepted: The mark overlays the picture so the rest of the dashboard keeps its size.
Since: 15.11a

## Changing dithering can leave the preview unchanged
Check the result on the display. An unsupported setting falls back to the OpenDisplay default.
Accepted: OpenDisplay applies these settings when it receives the picture.
Since: 14.1

## A picture in the last sends can be unavailable
Older pictures can disappear when other displays get updates. A restart clears all pictures.
Send the dashboard again for a picture with current data.
Accepted: All displays share 16 MiB of memory for pictures. The log is stored separately.
Since: 15.16a

## Focus can move off screen after deleting a rule
On a small screen the heading may be above the visible rules. Scroll up to find it.
Accepted: Studio focuses the heading without scrolling the page.
Since: 15.2c

## A missing entity can look like an invalid trigger
When Home Assistant rejects a nested trigger list, check the entities inside it too.
Accepted: Studio checks only the outer list for missing entities after a rejection.
Since: 15.2a

## Some remote buttons do not update the display immediately
A remote reported as an event or device trigger can follow the normal interval.
Use a button entity when available.
Accepted: Without a matching entity Studio cannot identify a press.
Since: 15.2b

## Only the last missed time of each rule counts after a restart
Studio can catch up on fixed times. It cannot replay events that happened while it was offline.
Accepted: Studio uses the latest fixed time per rule to decide what should be showing now.
Since: 15.2b

## A rule held back by the hourly limit can be forgotten
For rules without an end, only the last blocked start per display waits for another chance.
Restarting or reloading clears it. Check the dashboard after restarting.
Accepted: Studio keeps this pending start in memory.
Since: 15.2b

## A power cut can make Studio forget which rule was running
After power returns, the display can follow an earlier rule. Check which rule is running.
Accepted: Studio spaces writes to storage up to a minute apart to reduce wear.
Since: 15.2b

## A dashboard can return early after a restart
If a rule ended during a pause, restarting after resuming can skip the shortest interval once.
This can also happen when a timed rule showed the usual dashboard earlier.
Accepted: Studio reconstructs what needs sending from recent sends and the rules still running.
Since: 15.3a

## Choosing the dashboard of a running rule can leave a manual picture in place
If you make that dashboard the usual one, your manual picture can stay until the next refresh.
Use Send now to replace it sooner.
Accepted: Studio sees the same dashboard before and after the choice.
Since: 15.3a

## A deleted rule’s dashboard can stay on the display after a restart
This can happen if repeated failures hid the rule’s start in the last sends. Use Send now.
Accepted: Studio groups similar failures and can lose the reason for the first one.
Since: 15.3a

## A second finger can cancel a drag
Even tapping a button or panel with another finger can cancel it. Finish the drag first.
Accepted: Studio allows one gesture at a time.
Since: 2026-12-26

## A plot can take a long time to draw
On a 30-day plot, a label every second asks for over two million labels.
For a month of data, set **Label every** to 86,400 seconds (one day).
Accepted: Studio lets you choose the label interval independently of the time span.
Since: 2026-12-26

## Selection outlines can miss the edges of text
With display margins, the picture can shift slightly inside its outline. Check the preview image.
Accepted: The picture uses whole pixels and font sizes while the outline follows the original box.
Since: 16.14

## Widgets from a removed integration can stay in the library
This can happen if the last entry was removed before Studio loaded. Restart Home Assistant.
Accepted: Studio cannot tell this case from an integration configured in YAML.
Since: 20.4a

## A delayed rule can replace a timed dashboard early
This can happen if the system clock moves back while a rule waits for the hourly limit to end
and a timed rule fires again. Check the system clock and the running rule.
Accepted: Studio uses start times to decide which rule takes priority.
Since: 15.2b

## "Next" can skip a dashboard that the display does not show yet
"Next" and "previous" count from the dashboard whose turn it is, even if its picture is late.
If the display still shows A but it is already the turn of B, "next" goes to C.
Accepted: It keeps the rule simple, and several quick presses still count.
Since: 15.7b

## One press of some buttons moves the list twice
This happens on a press of over 10 seconds without news, with homee and Z-Wave JS, and with remotes
that have no event entity. Choose one kind of press in the trigger.
Accepted: Home Assistant has no common words for the parts of a press.
Since: 15.7b

## A press right after another one does not count
Two presses of a button within a second count as one. On some remotes (HomematicIP, Matter) a press
within a second after a long one is lost too. If the end of a press got lost, so can be the next one
within 10 seconds. Press again.
Accepted: One press must never move the list twice.
Since: 15.7b

## Several long holds in a row count as one
Only if the trigger names nothing but repeating news, such as "repeat" of Hue, and the holds are
less than 10 seconds apart. Choose "initial press" or "long press" instead.
Accepted: Studio cannot tell where one hold ends and the next begins.
Since: 15.7b

## A retained MQTT message moves the list at each restart
Its trigger fires whenever Home Assistant subscribes. Send the message without "retain".
Accepted: Nothing tells Studio that the message is old.
Since: 15.7b

## A step in a list is lost at a restart with "Keep up to date" off
Only if its picture had not reached the display yet. Press again.
Accepted: The cause of a step is not stored.
Since: 15.7b

## Studio is tested on one version of Home Assistant only
The full tests run on the newest version that the test plugin supports. Older supported versions are
not tested. On newer ones only the setup and the drawing of old dashboards are.
Accepted: One version keeps the tests fast.
Since: 2026-12-26

## Two rules at the same time of the day may start in another order than Studio foresees
Home Assistant waits a random part of a second before each. Studio says that the one that is later in the
list of rules wins. It can be the other one, and then a display shows that.
Accepted: Give the rules times that differ by a minute.
Since: 15.8a

## After a change of the time zone or the clock, a rule can start at another time than Studio foresees
Home Assistant plans the next start of a time ahead. Studio plans it anew when the time zone is changed
in the settings, and a start in that very moment can be missed. Home Assistant plans some other things
itself and follows the new zone late: the phase of the moon, an event for a whole day in a calendar if it
is planned already, and the next change of a schedule helper.
It tells nothing when the clock of the computer is set. After it was put back, a rule that started today
already is foreseen again, but starts tomorrow. After it was put forward, the next start comes later by
as much. Nor does it tell if `time_zone` in `configuration.yaml` is changed and only the core
configuration is loaded again. Then the next start can still come at the old time.
Accepted: Restart Home Assistant after such a change. To notice it, Studio would have to ask all the time.
Since: 15.8a

## The check for authors does not know the integration of an Inklet
`widget_devkit` cannot load a `provider.py` that imports its own integration at the top of the file.
Import it inside the function, as the guide for authors says.
Accepted: The check runs without Home Assistant, where that integration is not installed.
Since: 20.4b

## A battery level that goes up and down updates a display with a Status strip
OpenDisplay takes the level from the voltage, which drops a little during an update and comes back. It
is also missing after a restart, until the display was heard. Each change shown in the strip is sent at
the next check. Turn off the battery in the strip to avoid it.
Accepted: The battery is meant to be a reason for an update. The checks and the shortest interval limit it.
Since: 18.3b

## A Status strip does not show that Studio still works
While nothing else changes, its time can be days old, as on a display that no longer gets updates. "Last
sends" of the display tells the difference.
Accepted: A new time alone must not cost an update.
Since: 18.3b

## A widget of a package can hide its own changes about the display
If its provider wrongly says in `settled` that a value is no reason to send, that value stays old until
something else changes. Send the dashboard from the editor or with `force`.
Accepted: Studio cannot know which values matter.
Since: 18.3b

## What starts a rule and how long it lasts cannot be changed in the panel
The page of a rule changes only its dashboard and its name, and says that the rest stays.
Planned: 15.2d2 (how long, show at once) and 15.2d3 (what starts it).
Since: 15.2d1

## What was typed for a rule that somebody else deleted cannot be saved
The page keeps the input and says that the rule is gone, but offers no way to store it.
Planned: 15.2d2 saves it as a new rule.
Since: 15.2d1

## Two people who save the same rule at the same moment can undo each other
A save carries the whole rule as the page knew it. What somebody else stored while it was on its way
is replaced without a word, also by a switch in the list.
Planned: 15.2d2, where the backend checks what the edit started from and gets a command for the switch.
Since: 15.2d1

## Reloading or the sidebar of Home Assistant loses an edited rule without asking
Studio asks only for its own ways out: back, Escape and the tabs. Save the rule before you go on.
Accepted: The sidebar cannot be held back, as for the YAML of a dashboard.
Since: 15.2d1

## The turns of a list can come later than Studio foresees for today
The time of a dashboard counts from the arrival of its picture, and Studio reckons with none that
takes time (15.8b). With slow uploads that adds up over the day. The times are corrected at each
arrival. While a display fails or sleeps, its turns are told as if nothing arrived. A rule that goes
to the next dashboard counts from the one of that moment, so after late turns it can lead to another
one than was told in the morning. Where the shortest interval, failed uploads and rules overlap,
what is told is only approximate.
Accepted: Nobody knows how long the next uploads take, so the panel will say "about" (15.8c).

## Turning a very long text into a template can prevent saving
With about 2,000 characters or more, the template that `{}` starts can be too long, and Save is refused.
Undo it, or shorten the template to at most 2,048 characters.
Accepted: A text can be longer than a template, and so long a text on a display is rare.
Since: 19.3b

## A template made from an entity can look different
Choosing `{}` beside an entity in a text starts a template that Home Assistant writes, not Studio:
- It has no decimals set. For one decimal of an entity with a number, write
  `{{ states('sensor.kitchen') | round(1) }} °C`, with your own entity and unit. Without a number, such as
  while the entity is unavailable, the text is then not drawn.
- Numbers and words are not in the language of the dashboard: `21.5` and `on`, not `21,5` and "An".
- An entity that is missing or has no value shows `unknown` or `unavailable`, also with your own unit,
  and not "—".
- Spaces at the start and the end of the text are lost, and a number that stands alone can lose zeros
  at its end.
Use the entity without a template to keep all of this.
Accepted: The template stays easy to read.
Since: 19.3b

## A rule can seem changed by somebody else after a save without an answer
If the connection is lost while a rule is saved, and you change it further before Studio hears that it was stored,
the next save says that the rule was changed meanwhile. That was your own save. Look at it and save again.
Accepted: Nothing is lost, and Studio cannot tell who stored it.
Since: 15.2d2

## The bar of an uploaded photo shows no percentage
While a photo is uploaded, the bar only moves. Home Assistant's own way to send a file tells no
progress. The upload can be cancelled at any time.
Since: 17.6b

## An uploaded photo stays when it is not used
After an undo, when the element was deleted meanwhile, or when the upload was cancelled at the very
last moment, the photo stays in the media of Home Assistant, in the folder `opendisplay_studio`.
Studio never deletes one. It can be deleted in the media browser of Home Assistant.
Since: 17.6b

## An uploaded photo keeps the place where it was taken
Studio sends the file as it is, with all that the camera noted in it, as Home Assistant's own upload
does. Only people who can log in to Home Assistant can open the file.
Since: 17.6b

## HEIC and AVIF photos cannot be uploaded
Studio says so before it sends anything. An iPhone may convert a photo chosen from its photo library
to JPEG. If Studio cannot read it, save it as JPEG first.
Since: 17.6b

## Going to the YAML or ODL tab stops an upload
A photo that is still on its way is not used then, and Studio says that the upload was stopped.
Upload it again in the Design tab.
Since: 17.6b

## The title of a time in the picker of a rule can be another time
Beside a time that starts a rule, Home Assistant writes a title such as "When the time is equal to
1:00 AM". If the browser is in another time zone than Home Assistant, that title is converted and
the field is not. The field counts, in the time of Home Assistant.
Accepted: Home Assistant writes the title. Its automations have the same.
Since: 15.2d3

## If two people change what starts a rule, the page does not show what the other one chose
It says that this was changed elsewhere, that saving replaces it, and that leaving without saving
keeps it. To see the other choice, leave the page and open the rule again.
Accepted: Triggers have no short text, and Studio does not show raw YAML.
Since: 15.2d3

## Ungrouping loses when the group is shown
If a group is only shown in some states of an entity, or by an expression, ungrouping leaves its
elements always shown. Undo brings the group back. Elements that should come and go together can stay
in a group or a container.
Accepted: Each element would need a copy of it, and has a visibility of its own.
Since: 19.6a

## A rule for a button stops working after a change between the two OpenDisplay integrations
The OpenDisplay integration in Home Assistant and the one from HACS use different words for a press.
If the user goes from one to the other, a rule that was made for a button no longer starts, and
nothing says so. A way around: open the rule, remove the button and add it again with "A button on
this display".
Accepted: Home Assistant stores the word in the trigger. No step removes it.
Since: 15.2e

## The list of displays does not name a picture that was sent by hand
After a send by hand the row still names the usual dashboard, or that of the rule that runs, until
the next update brings it back. In a pause it names the one that got there last, and nothing after a
restart or if a later send failed. A way around: "Last sends" in the details of the display.
Accepted: The row says what Studio keeps on the display. No step removes it yet.
Since: 15.2e

## With OpenDisplay in Home Assistant, a button starts a rule when it is let go, and rarely not
A rule for a held button starts only at its end. About one short press in 16 is not seen at all: the
display counts presses up to 15, and the library misses the step back to 0 if it did not hear the
button while it was down. The integration from HACS starts the rule at once. A way around: press
again.
Accepted: That integration does not tell the begin of each press. No step removes it.
Since: 15.2e

## A lower limit can leave a later rule for a color without effect
The first rule that fits gives the color. The editor puts a rule in order when its own limit changes,
and leaves the others. If "is above 30" is changed to "is above 20", an "is above 25" that stands
after a rule with another comparison never counts. A way around: change the limit of that rule to
another number and back.
Accepted: The order says which rule wins, so the editor moves only the rule that is edited. No step
removes it.
Since: 19.6b

## A photo with a chosen part is a little softer on a display whose frame hides pixels
Studio cuts such a photo to its element first. If the frame of the display hides some pixels, the
whole dashboard is made smaller afterwards, and this photo is scaled a second time. The chosen part
stays right. A way around: none is needed on most displays, because their frame hides nothing.
Accepted: Studio draws a dashboard for several displays from one set of loaded pictures.
Since: 17.7a

## The picture of a camera or an image entity has no limit for its size
Files may have 16 MB and web pictures 32 MB, but an entity gives its picture as a whole, so Studio
cannot stop earlier. A very large one takes that much memory until it is drawn. A way around: choose
a smaller picture in the settings of the camera.
Accepted: Home Assistant already holds that picture in its memory. No step adds a limit.
Since: 17.7a

## A broken dashboard of a list has no name in the details of the display
While it is not its turn, the list names it "An unknown dashboard (deleted, broken or new)", because the tab
"Displays" gets only the dashboards that can be used. The same stands there for one that was made in
another browser since the page was opened. A way around: reload the page, and look at the list of
dashboards, which names broken ones.
Accepted: The rest of the list works, and that dashboard is passed over. No step removes it yet.
Since: 15.7c

## A transparent picture looks white in the dialog for its visible part
"Choose the visible part" shows white where a PNG or WebP is transparent. The display shows what is
behind the element there. The part itself is right. A way around: none is needed.
Accepted: The small picture for the dialog is a JPEG, which has no transparency. No step removes it.
Since: 17.7b

## The dialog for the visible part of a photo was not tried with a screen reader
The photo in "Choose the visible part" is one control for both directions. Its number tells only one
of them, from left to right if there is room for it. Its text tells both, but nobody has checked that
every screen reader says it after each key. A way around: "Center" goes back to a known place.
Accepted: Two controls would make the dialog harder for everybody else. No step changes it.
Since: 17.7b

## Two people save the same list of a display at the same moment
The list that is stored last wins, and the other one is gone without a word. It only happens if both
save before either page is told of the other change. A way around: open the list again and look at it.
Accepted: It needs two people and a moment. No step removes it yet.
Since: 15.7d

## Back and Reload of the browser lose input that is not saved
On the page of a rule or of a list, the buttons of the browser leave without a question. The way back
in the page, Escape and the other tabs of the settings ask. A way around: save before.
Accepted: Studio asks at its own ways out. No step removes it yet.
Since: 15.2d

## Saving a list again after a lost answer can begin a turn again
If the first save worked but its answer was lost, and the page was not told of the list yet, a new
dashboard in it gets another ID with the second save. If it was shown already, its time starts again.
A way around: wait a moment before saving again; the page closes by itself if the list was stored.
Accepted: The list is right, and only one turn is longer. No step removes it yet.
Since: 15.7d

## A dashboard changed in another browser looks the same on the page of a list
If it was deleted, made a Draft or given another size there, the page of the list still offers it. If it
is new in the list, saving is refused, and the page says why. If it was in the list already, the display
passes it over. A way around: reload the page.
Accepted: The panel is only told of changes to displays, not to dashboards. No step removes it yet.
Since: 15.7d

## An adjusted photo is a little softer on a display that hides its edge
A photo with a changed brightness, contrast or color strength is made in the stored size of its element.
A display whose frame hides some pixels makes the element smaller, so the photo is scaled a second time.
A way around: set the three sliders to 0.
Accepted: The look is right, and pictures are loaded once for all displays. No step removes it yet.
Since: 17.8

## The first adjustment can move a photo by less than a pixel
With "cover", Studio cuts an adjusted photo itself, and the renderer one without adjustments. They round
differently, so fine lines can look a little different after a slider leaves 0.
Accepted: Without adjustments every photo has to stay exactly as it was. No step removes it yet.
Since: 17.8

## Some settings cannot be changed for several elements at once
With several elements selected, the size of texts and icons, the turn, and the brightness, contrast and
color strength of photos are not among the shared settings.
A way around: set them one element at a time, or set them once and duplicate the element.
Accepted: A place and a size belong to one element, and a slider cannot show different values. No step adds them yet.
Since: 19.2

## In the hour that comes twice in autumn, "Later today" shows the same time twice
When the clock goes back, a rule at 02:30 starts twice that night. Both lines say 02:30, and nothing tells
which one is meant.
Accepted: The order is right, and it is one hour a year. No step removes it yet.
Since: 15.8c

## A display on Wi-Fi can need attention as "Not reachable by Bluetooth" although it gets its pictures
Home Assistant tells whether a display can be reached by Bluetooth only. A display that uses Wi-Fi and is too
far away for Bluetooth then needs attention in the list of displays, all the time.
Accepted: Home Assistant has no other reading, and most of these displays are heard by Bluetooth too. A Bluetooth
proxy near the display helps. No step removes it yet.
Since: 15.13d

## Studio keeps asking for the displays when Home Assistant always refuses
An older backend does not know the command, and someone who is no administrator may not use it. Studio asks again
every ten seconds while the list of dashboards or the tab "Displays" is open.
Accepted: Home Assistant refuses in the same way while it starts, and a refused question costs little. No step
removes it yet.
Since: 15.13d

## A copied rule can still react to the first display
When a schedule is copied to another display, a button in a trigger is replaced by the same button of
that display. It is not if the display has no such button, if a template names it, or if the trigger is
for the whole display. Pressing the button of the first display then changes both.
A way around: change the trigger of the copied rule; the review names each such rule.
Accepted: Nobody can know what a template or another device should become. No step removes it yet.
Since: 15.15a

## A copy whose answer was lost cannot simply be sent again
If the connection is lost while a schedule is copied, a second try says that a schedule was changed if
the first one worked. A way around: look at the new review, which shows whether anything is left to do.
Accepted: Nothing is lost, and nothing is copied that was not shown. No step removes it yet.
Since: 15.15a

## A dashboard deleted while a schedule is saved is still stored in it
If somebody deletes a dashboard in the moment in which another one chooses it for a display, or copies a
schedule with it, both are saved. The display then keeps its picture, and its settings say that the
dashboard is missing. A way around: choose another dashboard.
Accepted: It needs two people and a moment, and it is the same as deleting it later. No step removes it yet.
Since: 15.15a

## A rule saved just before a power failure can miss its first start
A rule with a fixed time and an end begins at once if it is saved, or copied, while it should run.
What runs is stored a moment after the rule. If the power fails in between, the rule is there after the
start, but begins only at its next time. A way around: send its dashboard by hand.
Accepted: It is one start, and only within a moment of saving. No step removes it yet.
Since: 15.15a

## A dashboard chosen while a button press waits can go out although updates are off
"Keep up to date" is off, and a press of a button waits whose rule names the usual dashboard. If
somebody now chooses another usual dashboard, that one can go out once, at once. After that nothing
goes out by itself again.
A way around: wait until the picture of the press is on the display, then choose.
Accepted: It is one picture, and of the dashboard that was just chosen. No step removes it yet.
Since: 15.15a

## The forecast can be wrong after a restart with a rule over a short message
A restart loses the text of a message. If a rule covers the message then, the forecast may still
say that the message comes back, but the usual dashboard does. It is right again after the next
picture.
Accepted: the display itself shows the right picture.
Since: 15.12b1

## Setting the clock back can allow more than 12 short messages an hour
The messages of the last hour are counted by the clock of Home Assistant. If it is set back, the
count begins again. The count for rules does the same.
Accepted: clocks are rarely set back, and the limit works again from then on.
Since: 15.12b1

## A short message that a person sent again can stay longer after a restart
If a person sends the picture of a running message again and Home Assistant then restarts, the
message is over, but its picture stays until the next refresh. With "Keep up to date" off that can
be long. Way around: send the dashboard yourself.
Accepted: Studio does not replace at once what a person has sent.
Since: 15.12b1

## A dashboard whose ID is made by hand to look like that of a short message is treated as one
Studio makes the IDs of dashboards and rules itself. If somebody writes one that begins with
"message-", a display can get that dashboard once more after each restart. A rule with the ID of a
running message makes the message last longer instead of starting. If the ID is no text, the last
delivery is stored a little later. A way around: use the IDs that Studio gives.
Accepted: Only an ID that is made by hand can do this. No step removes it yet.
Since: 15.12b1

## A short message can stay after its end if it arrives late, or after a power failure
A display that sleeps can get a message after the picture that already replaced it. And if the power
fails right after a message came back from under a rule, before the last sends were stored, Studio
does not know that it is there again. In both cases the message can stay until the next refresh,
which can be long with "Keep up to date" off. A way around: send the dashboard yourself.
Accepted: Both need a rare order of events within a short time. No step removes it yet.
Since: 15.12b1

## The editor calls a message that is sent again the card with the numbers
If a person sends the picture of a short message again and the display sleeps, the editor says that
the card with the numbers waits for this display, and later how that ended. The picture itself is
right, and "Last sends" calls it "A message". A way around: look there.
Accepted: Only a name is wrong, and only while such a picture waits. No step removes it yet.
Since: 15.12c

## A short message can be lost when Home Assistant restarts
Studio does not store the text. If a message had not reached the display before a restart, for
example because the display slept, it is not shown later. If that is not certain, the usual dashboard
comes back at once, perhaps without need. A way around: let the automation show the message again.
Accepted: The text is private, and a picture too many is better than a message that stays.
Since: 15.12d

## A power failure within a second of a picture can confuse a short message
If the power fails just after a message arrived that followed another one within a minute, it can
stay on a display with "Keep up to date" off until something else is sent. If it fails just after you
sent a picture during a message, the usual dashboard replaces your picture when the time of the
message is over. A way around: send the picture you want again.
Accepted: It needs a power failure in just that second. No step removes it yet.
Since: 15.12d

## A short message for a sleeping display can appear in a pause and stay until its end
A message waits for a display that sleeps. If you pause the display then, it can still show the
message when it wakes up, even after the time of the message. It stays until the pause is over. A way
around: send a dashboard yourself, which goes out also in a pause.
Accepted: OpenDisplay has the picture already, and Studio sends nothing by itself in a pause.
Since: 15.12d

## 12 short messages an hour can cause more than 12 pictures
Studio counts new messages and not pictures. After each one the display goes back to what it should
show: an earlier message, a rule or the usual dashboard. So a busy automation costs more battery than
12 pictures an hour. A way around: put several news into one message.
Accepted: Each message has to end, or it would stay on the display. No step changes it.
Since: 15.12d

## A short message stays after its end if the usual dashboard is gone by then
If the usual dashboard is deleted or becomes a Draft while a message is shown, nothing can follow.
The message stays until a dashboard can be shown again. A way around: choose another usual dashboard,
or set it to Ready again. The same happens after a rule.
Accepted: Studio does not choose a dashboard for the user.
Since: 15.12d

## Repairs calls a short message that cannot be drawn a dashboard
If a message that is shown for more than a day cannot be drawn, the text under Settings, Repairs says
after 24 hours that the dashboard cannot be drawn and asks you to open it. It is the message, and the
dashboard may be fine. "Last sends" says that it was a message.
Accepted: A message that cannot be drawn is very rare. No step removes it yet.
Since: 15.12d

## A migration of an Inklet that never returns keeps a thread of Home Assistant
Python cannot stop a thread, so it goes on until Home Assistant restarts. Each start, and the first
reload with this code, waits 30 seconds for it, and all dashboards wait with it. Then only the
dashboards and templates with the old form of this Inklet are shown as broken. A way around: repair or
remove the package, then choose "Reload widgets", or restart Home Assistant.
Accepted: Python cannot stop a thread. No step changes it.
Since: 20.4c

## A package of the user that hangs while Home Assistant starts holds up Studio
This is about code that hangs as soon as it is loaded, not about migrations. A reload gives it up
after 60 seconds, but the start has no such limit, so the panel does not come. A way around: remove
the folder of the package by hand and restart Home Assistant. An upload is tried first, so this
needs a package that was copied by hand or that hangs only sometimes.
Accepted: It needs a mistake that an upload finds before. No step changes it.
Since: 20.4c

## The traceback in the log has the whole message of an error of an Inklet
Only the message itself is cut to one line of 300 characters, for the panel and the log. The lines
below it are those of Python.
Accepted: Only Python itself writes it, and an author needs it. No step changes it.
Since: 20.4c

## Long labels of a package are shown whole
The name, the description and the author are cut, but not the category and the labels of options,
choices and sources.
Accepted: It harms only the look of its own card and properties. No step changes it.
Since: 20.4c

## A very large file in a package is read whole
Studio leaves out pipes, devices and folders, but has no limit for the size of a regular file that
was copied by hand. An upload has one.
Accepted: It is a mistake that is hard to make. No step changes it.
Since: 20.4c

## Entities are suggested only where a template takes one
Suggestions come inside the quotes of a function, such as `states('…')`, and after `states.sensor.`.
A name typed anywhere else in the template suggests nothing. Start with the function, which is
suggested too.
Accepted: Home Assistant's editor decides this. No step changes it yet.
Since: 19.4

## The field for a template shows a line number
It is there for a single line, too, and takes some of the width.
Accepted: Home Assistant's editor has no setting for it.
Since: 19.4

## Details of an entity cover the top of the list of suggestions
While you write a template in a wide window, Home Assistant shows the state and the name of the
marked entity beside its list. The properties have no room beside it, so the first two rows are
covered. The arrow keys move the details along with the marked row, and typing more of the name
makes the list shorter. A window of a phone does not show them.
Accepted: Home Assistant's editor has no setting for it, and the list can be used with the keyboard.
Since: 19.4

## A template with an endless loop holds up Home Assistant while you write it
The result below the field runs the template after each pause in typing, before it is stored. One
that counts very far holds up Home Assistant until it is done. The picture always did the same, but
only after the field was left. Write the limit of a loop first.
Accepted: the picture has no limit either, and only administrators can edit. No step changes it yet.
Since: 19.5

## The result of a template does not know the other fields
Each value can be fine, and the element is still not drawn, for example when a rectangle ends left
of where it starts. The line below the field shows the value then, and only the picture has the
warning. The same goes for an element that is hidden in another way: it says "Now: shown".
Accepted: the result is that of one field. No step changes it yet.
Since: 19.5

## The result of a template is written as in the template
A color is "red" and an option is "center", also when Studio shows them in German. Errors are in
English, as in the warnings of the picture.
Accepted: these are the words that a template has to give. No step changes it yet.
Since: 19.5

## A template that only counts entities does not notice a new one
The picture and the result below the field stay as they are when an entity is added or removed and
the template only counts them, as in `states.sensor | count`. The next change that draws the
picture, or a key in the field, brings the new number. For a template that also reads a state, a
change of that state does the same.
Accepted: Home Assistant names what is only counted separately, and Studio does not read that. No
step changes it yet.
Since: 19.5

## An Image or a Plot at a quarter turn can be a little soft
Elements at 90 or 270 degrees are sharp, but an Image or a Plot can still have mixed colors at its
edges and lines. The same goes for an element of an Inklet that is mirrored, or for a text of an
Inklet that gives no `y`. To avoid it, change the width or the height by one pixel.
Accepted: the pixels of an Image or a Plot are only known once it is loaded, and the others cannot be
measured alone. No step changes it yet.
Since: 19.7a

## A turned element with a template can be soft with `drawcustom`
When a template gives the angle, the place or the content of an element at a quarter turn, the Code
view shows no `pivot`. Home Assistant can then draw it a little soft from the copied text, while
Studio draws it sharp.
Accepted: the point would be wrong as soon as the template changes. No step changes it yet.
Since: 19.7a

## A turned element that hangs out of the display can be soft with `drawcustom`
The `pivot` in the Code view is right for the picture of the editor, which has a margin around the
display and is not made smaller for a frame that hides some pixels. `drawcustom` draws no margin. So
an element at a quarter turn that hangs out of the display can be a little soft there. In Studio it
is sharp.
Accepted: the text is that of the dashboard, not of one display. No step changes it yet.
Since: 19.7a

## An Inklet with a turned element can look softer in the devkit than in Studio
The devkit draws an Inklet with `odl-renderer` alone, without the point that Studio adds. So an element
at a quarter turn can have mixed colors there. On the canvas and on the display it is sharp.
Accepted: none of the Inklets of Studio turns an element. No step changes it yet.
Since: 19.7a

## Many elements at a quarter turn take a little longer the first time
Studio measures each element at 90 or 270 degrees before it draws it, about 0.001 s for each on a fast
computer and more on a small one. The result is kept until Home Assistant restarts, so only new or
changed elements take time, such as a turned clock.
Accepted: few dashboards turn more than a handful. No step changes it yet.
Since: 19.7a

## A turned text can shift when its group gets only wider or only higher
The size of a text is only known from the picture. When the sides of a group are not resized by exactly
the same factor, a text at 90 or 270 degrees in it can end up beside its place until it is moved back by
hand. For a long text that can be some pixels, and also when `Shift` keeps the proportions, because the
sides of the group are whole pixels.
Accepted: it needs a turned text in a group that is resized. No step changes it yet.
Since: 19.7b

## An element with a template for its angle can grow along the wrong side in a group
Scaling a group goes by the stored angle, not by the one that a template gives. When a group gets only
wider or only higher, an element that a template turns by 90 or 270 degrees grows along its other side.
Its size can be changed by itself afterwards.
Accepted: it needs a template for the angle in a group that changes its proportions. No step changes it
yet.
Since: 19.7b

## A copy can be too long for a much smaller display
A copy that is pasted on a smaller display is moved into reach, but not made smaller. One that is more
than about twice as long as a side of that display is still in the dashboard, but saving is refused until
it is made smaller. A turned element is not affected more than an upright one.
Accepted: it was so before elements could be turned. No step changes it yet.
Since: before 19.7b

## A larger padding makes a group smaller, but not what is in it
A new padding of the display makes an element shorter that is too long for it. Of a group only the frame
gets shorter then, and an element at its end can lie outside of it. Undo brings the group back; making
it smaller by a corner first scales what is in it.
Accepted: it needs a group that nearly fills the display. No step changes it yet.
Since: before 19.7b

## A text that was just changed is moved by its old size until the next picture
Aligning, the arrow keys at the edge of the display and a new padding go by the size that a turned text
has in the last picture. Right after its size or its words were changed, that is still the old one, and
the text can end some pixels off. Doing it again once the picture is there puts it right.
Accepted: it lasts for a moment. No step changes it yet.
Since: 19.7b

## A copy can take a dashboard above 256 elements
Duplicating and pasting do not count the elements. With more than 256 of them the dashboard is still
shown, but saving is refused until some are deleted. Undo takes the copy back too.
Accepted: it needs a very full dashboard. No step changes it yet.
Since: before 19.7b

## A turned Inklet takes longer to draw
Each element of a turned Inklet is turned by itself. A full Calendar takes about 0.5 to 1 s instead
of 0.02 s on a fast computer, and more on a small one.
Accepted: a display is drawn a few times in an hour. No step changes it yet.
Since: 19.7a

## Something turned cannot be longer than twice the display
Width and height are stored as before turning, and each is at most twice that side of the display.
So a strip at 90 degrees cannot reach the full height of a display that is more than twice as high
as wide. On a smaller display a turned group is made smaller as a whole for this reason. Something
turned inside that group that is still too long is cut and can move: one of 100 × 296 at 90 degrees,
in a group at 180 degrees, is only 256 high on a display of 296 × 128. An element that is more than
twice as wide or high as the display, such as a pattern with many columns, can lose its ends when it
is turned.
Accepted: a strip like that needs a long, narrow display, and an element that large is rare. No step
changes it yet.
Since: 19.7a

## Something turned can be one pixel beside its neighbor behind a frame
When the frame of a display hides some pixels, the picture is made a little smaller. Between
something turned and something upright that touch, a gap of one pixel can then appear.
Accepted: each element is rounded to whole pixels. No step changes it yet.
Since: 19.7a

## Some elements are a little off inside something turned
An element can be up to a pixel beside its place when it is mirrored, at an angle other than a
quarter turn or at a fraction of a pixel. A mirrored one can also be a little soft. A Plot with an
angle of its own turns about the middle of its box, which can put it some pixels off. For an Image
with clear edges, the frame in the editor goes by the middle of its box, while the picture turns
about what is visible of it.
Accepted: whole pixels cannot say it more exactly. No step changes it yet.
Since: 19.7a

## An Inklet of somebody else can lose parts when it is turned
What a renderer returns has to say where it is. A text without `y` can stay at its upright place or
lose a part near the edge. A Plot without all four sides gets a wrong place or size. A `pivot` given
as a word or in percent counts as the middle. What an Inklet draws outside of its own frame, and
what of a mirrored element is outside of the picture before turning, can be missing: a mirrored
strip of 240 × 10 on a display of 128 × 296 loses 45 columns.
Accepted: no Inklet of Studio does any of this. No step changes it yet.
Since: 19.7a

## The Code view of something turned is not always the same with `drawcustom`
Studio draws all of this right, but Home Assistant can draw the copied text differently:
- `drawcustom` has only the display to draw on. A strip that is longer than the display is wide
  loses its end. An element at another angle than a quarter turn, or a mirrored one, loses what is
  outside of the display before it is turned. At 90 or 270 degrees, an element as large as the whole
  display can lose its outermost line.
- A template for the place or the angle is shown as its result, and is not calculated again. If it
  fails, the text has the stored value, while Studio leaves the element out.
- The point that an element with an angle of its own turns about is that of the present values.
- When one picture of an Inklet cannot be loaded, its other pictures with an angle of their own turn
  about the middle of their box.
Accepted: ODL has no turned group, so each element is turned by itself. No step changes it yet.
Since: 19.7a

## No "Rotation" field in a group that a layout has placed

An Inklet or a container in a group shows no "Rotation" in the properties when that group is in a
container that arranges its elements. The other numbers of its place are missing there too. The
button "Turn 90° to the right" and the context menus turn it.

Accepted: the panel has no place fields there at all. No step changes it yet.
Since: 19.7b

## Widgets and containers turn only by quarters

The round handle of an Inklet or a container goes to 0, 90, 180 or 270 degrees, also with `Ctrl` or
with Snap turned off. A Text or another single element can have any angle.

Accepted: their pictures stay sharp at quarter turns. 19.7 plans other angles, but has no step for it yet.
Since: 19.7b

## Limits of resizing something turned

A turned Text, an element at any other angle than a quarter turn, and a turned one with a template for
its place or its size have no squares. Neither do the points of a turned line or polygon have handles.
Type the numbers in the properties, or set the rotation to 0 first.

A turned arc or icon can move by a few pixels when the picture comes after resizing. So can a turned QR
code that is resized before its first picture. Move it back with the arrow keys.

Accepted: only the picture knows the middle of a Text, and a template cannot follow the new place. The
ink of an arc or an icon does not grow exactly with its box, and moving it once more after the drag would
be a second change. No step changes it yet.
Since: 19.7c

## Elements that are turned differently do not move together

An element in a turned container and one outside of it, or in another turned container, cannot be dragged,
moved with the arrow keys, aligned or spread together. Move one after the other. The points of a line or a
polygon in something turned have no handles; its numbers are in the properties.

Accepted: they have no common directions to be stored in, and it is rare. No step changes it yet.
Since: 19.7c

## Moving an element right after a container was turned can shift it by some pixels

The middle of what an element draws comes from the picture. Until the first picture with something
turned is there, a Text that goes into or out of a turned container turns about the middle of its
box and can end up some pixels beside its place. Waiting for the picture first, or moving the Text
afterwards, helps. An Image or a Plot with empty edges, and an element at any other angle than a
quarter turn, can be a little off at any time. So can a Text whose anchor is in its middle, by one
pixel: the editor calculates its box from its width, and the backend from its letters.

An element that would be too far away to be stored in its new container comes back as far as it has
to. On a long, flat display that can be a lot.

Accepted: the shift is seen at once, and one undo takes it back. No step changes it yet.
Since: 19.7c

## A copy of the ODL of a shrunk text does not shrink

The ODL tab shows a Text with a box in the size it has at that moment. If its value is a template,
the template stays in the ODL, so a copy of it used outside Studio keeps that size when the value
changes. The same is true of the point it turns about if a template sets its place.

Accepted: ODL has no setting for a text that shrinks. In Studio the size follows every value.
Since: 19.8

## The outline of a text can reach out of its box

The outline of a Text with one line and a stroke can reach out of the box it shrinks to, on each
side by up to its own width. Leave that much room around the box.

Accepted: a text that fits is drawn exactly as without a box, and so is its outline.
Since: 19.8

## Colored words in a box stand a little higher or lower

One line with color markup that shrinks to its box is not at the same height in it as the same line
without the markup: some pixels lower at the top of the box, and some higher at its bottom. It stays
in the box.

Accepted: only the exact layout of the renderer measures such a line as it is drawn.
Since: 19.8

## A Text copied from another dashboard can shift by some pixels in something turned

The backend tells where the middle of the letters is only while something in the dashboard is turned.
A Text that is copied in a dashboard with nothing turned, and pasted into something turned elsewhere,
turns about the middle of its box. It can then be some pixels beside its place. Moving it helps.

Accepted: the shift is small and is seen at once. No step changes it yet.
Since: 19.7c

## The box of a text in a group does not follow one side

When a group is made only wider or only higher, the box of a Text in it grows or shrinks evenly, as
the size of its letters does. Resize the box by itself afterwards.

Accepted: a group scales every size that names no direction in this way.
Since: 19.8

## The squares of some elements stay free with a template for their place

A Circle, an Icon and a Text without a box keep their squares when a template gives `x` or `y`.
Pulling a square then writes a new place beside the template, which the template overrides, so the
opposite side moves on the display. Change the size in the properties instead.

Accepted: it is older than 19.8, and the size is still right. No step changes it yet.
Since: before 19.8

## A Text without a width can be pasted some pixels beside the pointer

Its width is estimated when it is pasted at a point, so it can land some pixels beside it. Moving it
helps. A paste by a step keeps the place.

Accepted: the shift is small and is seen at once. No step changes it yet.
Since: before 19.8

## The touch area of something at an angle is larger than what is seen

At any other angle than a quarter turn, the area is the upright box around the element. So a tap
beside a corner of it counts too, unless another area is drawn above it there.

Accepted: a finger is not that exact. No step changes it yet.
Since: 21.1a

## An older version of Studio drops newer settings of a dashboard when it saves

Studio stores only the settings that it knows. After going back to an older version, a dashboard that
is saved there loses what came later, such as a touch area or the box of a text. The version before
that save is kept, and can be restored after the update.

Accepted: no setting is protected from this. No step changes it yet.
Since: before 21.1a

## A picture inside a dashboard looks soft in a larger frame

Studio shrinks a picture to the size of its frame when it is put into the dashboard, and cannot
make it sharp again when the frame grows later. Put it in again from its source at the new size.

Accepted: the small size is what lets it travel with the dashboard.
Since: 17.9

## "Crop" shows more of a picture that was put into the dashboard

"Crop" does not scale, so the part it shows depends on the size of the picture, and Studio has shrunk
that. "Cover", "Contain" and "Stretch" show the same part as before. Use "Cover".

Accepted: the button "Keep in the dashboard" is off for "Crop" and says why. This is only seen when
"Crop" is chosen afterwards.
Since: 17.9

## The panel opens slowly with many pictures inside dashboards

The panel loads all dashboards whole when it opens, with the pictures inside them. Many dashboards
with some hundred kilobytes each take long on a slow connection. Pictures in the media folder do not
have this effect.

Accepted: few dashboards have such pictures. No step changes it yet.
Since: 17.9

## Pictures in the options of Inklets do not count for the limit of a dashboard

Only the pictures of Image elements count for the 400,000 characters of a dashboard. One in an option
of an Inklet has the limit of that option, 4,096 characters for a text.

Accepted: such a picture is small.
Since: 17.9

## A dashboard with extremely much text cannot be saved or previewed

Home Assistant cuts the connection when the panel sends it more than 4 MB at once. A dashboard comes
near that only with hundreds of the longest texts, above all with emoji, and a picture inside it adds
up to 400 KB. The panel then loses its connection, and what was not saved stays unsaved. Fewer or
shorter texts help, or a smaller picture.

Accepted: it was nearly possible without pictures before. No step changes it yet.
Since: before 17.9

## An assistant gets the names of all displays and dashboards

While AI assistants may use Studio, the names go to them as they are, also those of displays and
dashboards that show something you did not share with assistants. A name is only hidden if Studio
recognizes an address, a password or a token in it. Give them names that tell nothing private, or
leave the switch off.

Accepted: a name is what the user and the assistant call a dashboard by. No step changes it yet.
Since: 22.1b

## An assistant does not learn of a broken dashboard

A dashboard that Studio cannot use is not in the list that an assistant gets. The list of dashboards
in Studio shows it and says what is wrong.

Accepted: an assistant could do nothing with it. No step changes it yet.
Since: 22.1b

## An assistant can stop working when you turn off AI assistants in Studio

If "OpenDisplay Studio" is still selected in the settings of an assistant, Home Assistant refuses all
of its tools, and it answers with an error. The same happens while Studio is disabled or after it was
removed. Deselect it there first, or do it afterwards and save.

Accepted: off has to mean that no assistant can know of Studio, and the page with the switch says it.
No step changes it yet.
Since: 22.1b

## A new Text lands a little beside the pointer

A new Text that is dropped from the Library lands some pixels beside the pointer (2 to 4 in a test),
in upright containers too. Its size is only estimated until the first picture after the drop.

Accepted: the backend measures a text, so its real size is known only after the drop.
Since: before 19.7c

## Texts beside each other can get different letter sizes

Each Text with a box looks for the largest size that fits its own box or its own place in a row, a
column, a grid or a masonry. So a short text beside a long one can have larger letters. By the top or
the bottom of their places, their lines can also stand some pixels higher or lower than each other.
Give all of them a `size` that also fits the longest one.

Accepted: each text is as large as it can be. No step changes it yet.
Since: 19.8

## An assistant can read a secret that Studio does not recognize

Studio hides addresses, passwords and tokens from an assistant by their usual form. It does not find
"The alarm code is 1234", `nas.local`, an address that a template puts together, or a password that
stands alone.

Accepted: no filter finds every secret, and the page with the switch says not to put any in a
dashboard. No step changes it yet.
Since: 22.1c

## An assistant finds some harmless texts hidden

A text or a template is hidden as a whole if a part of it looks like a secret, for example a link to
a public page, "Login: at the desk" or a template with a variable that is called `token`. The id of
a device in a Device card is hidden too.

Accepted: the assistant can still move and change the rest of the element. No step changes it yet.
Since: 22.1c

## A copy of a picture inside a dashboard can go over the limit

Pasting or duplicating an Image does not check the room for pictures. If the 400,000 characters are
exceeded, the dashboard cannot be saved until a picture is removed or the step is undone. The message
names the element and how much was left.

Accepted: the limit of 256 elements works the same way.
Since: 17.9

## A text can move by some pixels when "Shrink to fit" is switched

A Text that is turned, that has color markup, or that a row, a column, a grid or a masonry places,
can move by some pixels when "Shrink to fit" is turned on or off. With it the box decides about the
place, and without it the letters do. One that no container arranges can be moved back by hand. Undo
restores either one.

Accepted: the letters keep their size, and the shift is seen at once. No step changes it yet.
Since: 19.8

## A text does not go back to its old look when "Shrink to fit" is turned off

Turned off later, the text has its largest size again and wraps at the width that its box had. A long
value can then need more room than before. Empty "Wrap width" to have it in one line. Undo right
after turning it on brings the old text back.

Accepted: the size that was drawn last fits only one value. No step changes it yet.
Since: 19.8

## Two drawings that never end stop all pictures

At most two pictures are drawn at once. If the renderer or a library that it uses hangs in a
drawing, that place stays taken until Home Assistant restarts, and two such drawings stop all
previews and sends. Only Inklets are stopped after a while.

Accepted: it has not been seen yet. No step changes it yet.
Since: before 17.2

## Two open tabs of Studio can have different copies

Each tab keeps what was copied in it. What is copied in another tab later is only pasted after a
reload, or if nothing was copied here yet.

Accepted: this was so before pictures could be kept in a dashboard. No step changes it yet.
Since: before 17.9

## Native colors (17.2a-3)

- A picture stays in full color while OpenDisplay is not loaded, for example without any display, and
  in the first moments after a start of Home Assistant. OpenDisplay then makes the dots, as before.
- Studio remembers the colors of a display that is not loaded only until Home Assistant restarts.
  Until it is loaded again, its pictures have the colors that the dashboard is designed for.
- After the update to native colors each display gets one new picture, also if nothing looks different.
- A color that the display does not have becomes its nearest one. Light grays become white and
  disappear, a dark gray becomes red on a display with six colors, and red becomes white on one with
  black and white. This happens to a dashboard that is made for another display.
- A picture also stays in full color, in the editor too, if OpenDisplay would not send exactly the
  pixels that Studio makes. That is so for a dashboard of another size than its display, for a
  display with a "Display mode" other than the default in OpenDisplay from HACS, and for a color
  scheme that Studio does not know. OpenDisplay then makes the colors with the settings of the
  dashboard, as before.
- Studio reads the display mode from what OpenDisplay 4.2 and 4.3 keep for a display. If a later
  version keeps it elsewhere, Studio takes the display for one in its default mode.
- An older picture that is sent again from the last sends keeps the colors and settings it had, also
  if the display was set to another mode or other colors since.

## Studio does not notice a picture from the app on a phone

The app sends to the display directly, and nothing tells Home Assistant. Until the next send Studio
takes its own picture for the one that is there. So a tap would count for the touch areas of a picture
that is gone. The same is true for a picture that the app sends while Home Assistant is off.

Accepted: nothing tells of it. No step changes it yet.
Since: 21.2a

## A picture of another sender that arrives late can go unnoticed

Something else sends to a display, and Studio sends meanwhile. The other picture can arrive after that
of Studio. The image entity of OpenDisplay tells of it. If that is disabled, taps do nothing on a
picture that Studio sent within five minutes after such a call, until the next picture. If the call
takes even longer, a tap counts for the picture of Studio although it is gone. So it does after a
restart, if something sends before Studio is loaded.

Accepted: nothing tells of it. No step changes it yet.
Since: 21.2a

## Inklets and containers only turn by 90, 180 and 270 degrees

Elements such as a text or a rectangle can have any angle. An Inklet or a container cannot, neither
in the editor nor in the YAML tab.

Accepted by the maintainer: at other angles text and lines look rough on small displays, and layouts,
squares and drops would all need more work.
Since: 19.7

## An assistant gets no list of elements when there are very many Inklets of others

An answer of `list_elements` or `describe_elements` above 32 KB is refused as a whole. For the list
that takes about 50 more Inklets whose names and descriptions are as long as allowed, or 130 of usual
length. One Inklet with a definition above 32 KB cannot be described either.
Since: 22.1c

## Studio does not notice the start screen of a display

After a power cut a display can draw its own start screen, unless it is set up without one. Nothing
tells Studio, so a tap would count for the touch areas of the picture before. That is so too if Home
Assistant was off meanwhile. Send the dashboard again.

Accepted: nothing tells of it. No step changes it yet.
Since: 21.2a

## Colors that a display lacks (17.2a-3b)

- A dark fill that becomes black hides black text, icons and lines on it.
- Yellow or light gray ink becomes black where the display lacks it, and cannot be seen on black.
- Yellow ink on white stays yellow on a display that has yellow, and is hard to read.
- A rectangle that is used as a line and is thicker than 2 pixels counts as a fill, so it can become
  dots. A bar of a chart that is at most 2 pixels high or wide counts as a line, so it is solid.
- A pixel of a soft edge that has exactly the color of a dotted fill gets the dots of that fill.
- A color written in a text, such as `[yellow]`, is replaced by its shortest name. The renderer
  breaks and cuts a text with these names in it, so a line can hold a little more than before.
  Only an orange of three digits, such as `[#f80]`, gets a longer one, on a display with orange.
- A color inside `pattern` and a color with transparency get the nearest color of the display.
- Each different light fill color takes one more pass over the picture, up to 0.16 seconds on
  1200×1600. Only the last four are kept, so more of them in one dashboard cost that each time.
- With the method `none` a photo gets the nearest color, so bright red in it still becomes white on
  a display without any color.

Accepted: the rule goes by what a color is used for, and not by what is around it. Step 17.12 will
warn of colors that cannot be told apart.
Since: 17.2a-3b

## Old touch areas can come back with an old file

The file of the last sends has touch areas only while Home Assistant is off, so a backup that is made
while it runs has none. A tap can count for the touch areas of an old picture in two cases:

- somebody copies the file while Home Assistant is off, and puts it back after other pictures were
  sent
- the file cannot be written at the start, a new picture is sent, and Home Assistant crashes before
  the file is written again

The next send corrects it.

Accepted: the file cannot tell that it is old. No step changes it yet.
Since: 21.2b

## A swipe or a tap can get lost, or be taken for something else

A display tells of a finger by Bluetooth advertisements, and some are not heard. Without the begin, a
tap or a swipe is lost. So is the first one after a time in which the display was not heard at all. If
only the begin of a swipe comes late, it can look like a tap. If neither the end of one touch nor the
begin of the next is heard, both look like one swipe. So do two fingers, because OpenDisplay tells
only of one.

Accepted: nothing tells what was not heard. Touch is not meant for things such as door locks.
Since: 21.3a

## The entity "Touch" is silent if that of OpenDisplay is disabled

Studio hears of a finger only through the first touch entity of OpenDisplay. If the user disables
that, "Touch" stays and never tells of anything. Enable it again.

Accepted: there is no other way to hear of a finger. No step changes it yet.
Since: 21.3a

## After a restart, a tap can name another dashboard with the same picture

Two dashboards with the same picture have different touch areas. If the first one waits for a sleeping
display and the second one is sent too, the areas of the second one count. After a restart of Home
Assistant the event "Touch" still has the right area, but the name and the ID of the first dashboard.

Accepted: the file has the areas without their dashboard. The next send corrects it.
Since: 21.3a

## Some costly SVG drawings are accepted when pasted and fail only when drawn

Accepted: how long a drawing takes is only known when it is drawn. The limits of its time
and its memory end it.
Since: 17.10a

## A few rare YAML texts are read differently for an assistant than in the editor

The backend and the editor can disagree on a line break written as `\` before an empty line, on a
block text (`|` or `>`) of only blanks, and on the last empty lines of a block text at the end. The
backend also reads `-0` as `0`.

Accepted: these are rare, the validators check the result, and the user reviews it.
Since: 22.1d

## Some SVG drawings are not as sharp as they could be

An Image that shows a whole drawing on a frame of more than 4 million pixels shows it smaller, in the
middle: the renderer enlarges no picture for this. A drawing that is stretched has slightly soft
edges, because it is drawn in its own proportions first.

Accepted: larger pictures take too long on a small computer, and 2560 x 1440 is below the limit.
Since: 17.10c

## The Code view shows an SVG drawing in its own size if a template gives that of its frame

Accepted: the size is not known then. The display itself has the right one.
Since: 17.10c

## Several costly SVG drawings hold up a picture

Each may take 2 seconds, and they are drawn one after the other. After a failure it is not tried again for
10 minutes.

Accepted: a dashboard with many such drawings can only come from a file or from YAML.
Since: 17.10c

## The Code view keeps an SVG that a template holds

Accepted: a template is shown and exported as it was written, and ODL knows no SVG. So the text of the
Code view does not draw this Image elsewhere. The display itself shows it.
Since: 17.10c

## An SVG drawing that is much too long does not cover its frame

If covering the frame takes more than 25 million pixels, such as 1000 to 1 in a square, a gray box
with a warning is shown.

Accepted: the renderer enlarges the whole drawing before it cuts it.
Since: 17.10c

## An SVG drawing can have red dots at its edges

On a display with red and without grays, the soft edge of a black drawing can get a few red dots.

Accepted: a drawing counts as a photo, and its grays become dots of all colors of the display.
Since: 17.2a-4

## The touch settings do not know your displays

The section "Touch" says what touch needs, but not if one of your displays lacks it or sleeps. The
details of a display, under Displays in the settings, name its parts.
Accepted: the help text says what touch needs in general. No step changes it yet.
Since: 21.1b

## The frame of a touch area follows a moment later

While an element is dragged, its dotted frame stays where the last picture had it.
Accepted: Only the backend knows where a tap counts, so the frame comes with the next picture.
Since: 21.1b

## An assistant can see a value in the name of a shared entity

Home Assistant can give an entity a name from a template, such as "Kitchen 21.5 °C". An assistant
that searches entities gets the names of those that you share, so it gets such a value too.

Accepted: a name is what the assistant finds an entity by, and Studio cannot tell how it was made.
Since: 22.1c

## An assistant can guess, and Studio does not notice every entity in its proposals

Studio shows an assistant `(hidden)` in place of a password or another secret that it recognizes. But
it does not protect against guessing: positions and warnings tell the size of such a text, and by
trying an assistant can confirm a guess. It may only add entities that you share, but Studio does not
notice one that a template puts together, one that an Inklet hands to a data source as a text, or
one that a device or an area brings. An address such as `media-source://camera/camera.door` gets the
warning of a web address, not a refusal.

Accepted: the assistant gets no value and no picture, and you review each proposal.
Since: 22.1d

## An SVG drawing has no text and no pictures in it

The dialog names what it leaves out.

Accepted: a drawing loads no fonts and no files. Text can be turned into paths in the drawing program.
Since: 17.10e

## Some ways to write an SVG drawing are not understood

- Sizes in `em` and the text of old Inkscape files are lost.
- A color that a style names itself, such as `--icon: red`, is dropped. `var()` takes its replacement, or
  black without one.
- A style rule such as `a rect` does nothing, because a link is a group afterwards.
- If `viewBox` has other proportions than `width` and `height`, the drawing gets those of `viewBox`, also
  with `preserveAspectRatio="none"`.

Accepted: the dialog shows the result before the drawing is added.
Since: 17.10e

## An SVG drawing comes only from the dialog

No media file, web address or entity gives an SVG. A drawing cannot be exchanged in its element, only
added again. What is left out of a drawing in an imported file is not told.

Accepted: a drawing is checked where it is pasted, and the import draws it cleaned.
Since: 17.10e

## An SVG drawing can pass the check and be too slow later

Accepted: the check draws it with at most 640 pixels. A larger frame that takes too long shows a gray box
with a warning.
Since: 17.10e

## An SVG drawing is scaled once more on a display with margins

Accepted: this is the same for photos. Its edges are slightly softer there.
Since: 17.10e

## A color can match its background on a display with grays

A color becomes the gray that is as dark as it looks. So red cannot be seen on dark gray, and two colors
that are as dark look the same. A color with transparency and the soft edge of a photo or drawing still
become the nearest gray, so a half transparent red can be too light.

Accepted: every color has to become one of the grays.
Since: 17.2a-4

## A color inside a text can cost some letters on a display with grays

`[r]Hot[/r]` is drawn as `[#555]Hot[/#555]` there. The renderer breaks and cuts a text with these names
in it, so a text with a maximum width can lose more letters than before.

Accepted: the renderer has no short name for these grays.
Since: 17.2a-4

## Renaming a touch area does not look for its rules

The help text at a touch area always says that a new name has to be changed in its rules too. It
does not look whether a rule uses the old name. Such a rule says that its touch area is missing once
the dashboard is saved. Automations of Home Assistant cannot be found reliably.

Accepted: the rule itself names the area that is missing.

Since: 21.3b

## Only plain touch triggers are known again

A rule names a touch area or a swipe, and says that an area is missing, only for a trigger as Studio
writes it. After more was set in the picker of Home Assistant, such as an ID or a variable, the rule
says "something in Home Assistant" and does not miss an area.

Accepted: the same is so for the buttons of a display, and the rule still works.

Since: 21.3b

## A new rule for a touch area can propose its own dashboard

The rule page proposes the first other dashboard that fits the display. That can be the one with the
touch area, which the user then has to change.

Accepted: the user chooses what the rule shows anyway.

Since: 21.3b

## Touch stays on offer while the controller's own entity is disabled

Studio's entity "Touch" follows the entity of OpenDisplay for the touch controller. If only that one
is disabled in Home Assistant, the rules still offer touch areas and swipes, but none of them starts
anything.

Accepted: only someone who disables that entity by hand gets there.

Since: 21.3b

## An Inklet that is slow in a proposal can hold a render place for a while

Studio stops the check of a proposal after 40 seconds, but it cannot stop an Inklet that is just
drawing. Its render place is free again when it ends, after 30 seconds at most. A next check can
begin before that, and pictures for displays wait then. The same happens when a check is stopped for
another reason. An Inklet that hangs in a check counts as hanging for the displays too, as it does
after a preview.

Accepted: only an Inklet that hangs takes that long, and it is not drawn again before it ends.
Since: 22.1d

## An older picture is sent again in the colors that the display had then

"Send again" sends a picture as it was drawn. If the display has other colors or another display mode
since then, colors that it lacks become the nearest ones, without dots.

Accepted: only its size is checked, and a picture of long ago cannot be drawn again.
Since: 17.2a-4

## An assistant is not told what its change moves elsewhere

`propose_changes` tells positions and warnings only of the elements that it added, set or moved, and
of what is in them. In a container with an automatic layout, a change of one element can move or
squeeze the others beside it. The assistant is not told.

Accepted: the user sees it in Studio, and old warnings would fill the answer.
Since: 22.1d

## Text can be hard to read when a dashboard does not use only native colors

With `nativeColors: false` everything is dithered. Texts and thin lines in a color that the display
lacks are then made of dots. On a display with red, a gray area can have single red dots at its
edges.

Accepted: that is what the option does, and it is on unless the user turns it off.
Since: 17.2b-1

## Dashboard settings do not always say that OpenDisplay makes the colors

The section "Colors" gives no reason if the color library fails while a picture is drawn. It gives
none either while the display is not loaded, for its colors, its "Display mode" or a mismatch in size.

Accepted: a failure is in the log, and the reason is there again once the display is loaded.
Since: 17.2b-2

## An open list of proposals can show one that is too old

A proposal of an assistant is gone after 7 days. A list that is open at that moment shows it until
the next proposal comes or goes. A review of it then says that it does not wait any more.

Accepted: a timer for this would be more code than the case is worth.
Since: 22.2a

## Some lists offer no custom color

The lines of a plot and other lists in an element, and "Background" in Dashboard settings, are edited
in a form of Home Assistant that offers only the colors of the display, and for the background the
stored one. The YAML tab accepts any color there.

Accepted: every other color field has "Custom color…", also the background in the properties of the
dashboard, and few lines of a plot need one.
Since: 17.2b-3

## An Inklet of others may not know a custom color

An Inklet can compare the color of an option with the names of the colors of the display. A code such
as `#12ab34` can then give another picture than expected, or a message in its place.

Accepted: the contract for Inklets says which codes to expect. All built-in Inklets take them.
Since: 17.2b-3

## A kept color can be hard to see where OpenDisplay makes the colors

With OpenDisplay from HACS Studio suggests to keep the colors that a new display lacks. If the
dashboard has another size than the display, or the display has a "Display mode" of its own,
OpenDisplay makes the colors nevertheless, and a red text can become dots on black and white.

Accepted: Dashboard settings say when OpenDisplay makes the colors, and each color can be replaced.
Since: 17.2b-4

## A new order can be told of the wrong element

If an assistant proposes to move A behind B, the list of changes can say that B got a new place. The
list compares only the order before and after, and both say the same.

Accepted: the result that the user sees and applies is the right one.
Since: 22.2a

## Text on a color of an Inklet can be hard to read in rare cases

The School timetable and the Waste collection choose a text color that can be read on a highlight in
native colors. They cannot always know how the highlight looks on the display:

- "Use only native colors" is off. Then a few combinations, such as white on a red bin on a black,
  white and yellow display, can be hard to read.
- "How dots are placed" is set to "None". A gray highlight then becomes black or white, and
  a gray text can become the same.
- The highlight is a color of your own that is almost a color of the display, such as `#11ff00` on a
  display with green. It gets darker there than Studio expects, and the text can get the same color.
- On a display with four grays, a very dark gray of your own, such as `#222222`, gets lighter than
  Studio expects, and a dark gray or red text disappears on it.

Accepted: the colors offered for the display work with native colors, and another color helps.
Since: the repair of the two Inklets, 2026-12-27

## A test picture has no text in color and one kind of dots

The test pictures of a display show text only in black and white. The shades are made of dots with
Burkes, which is the default. A dashboard that chose another method for its dots looks different.

Accepted: the pictures show what a display can do, and a dashboard has its own preview.
Since: 17.13-1

## The marks on the test picture for the edges end at 40 pixels and are not exact

The marks are 2 pixels apart and go up to 40. On a small display they are 4 pixels apart and go up
to 24, 16 or 8, or the numbers would cover each other. A tiny display has none. So the number that
somebody reads can be up to three pixels too large, and a frame that hides more than the last mark
cannot be measured.

Accepted: a little more room does no harm, and the margins can still be entered by hand.
Since: 17.13-2

## The preview of a test picture can be of the colors that a display had before

If OpenDisplay sets a display up with other colors just while its test picture is drawn to look at it,
the picture can still have the old colors.

Accepted: the next preview is right, and sending checks for this and draws the picture again.
Since: 17.13-2

## Something without dithering can have dots, and the other way round

Studio compares the finished picture with one of all that is off, and does not know what lies on
top. Two things follow where something with dithering "off" meets something dithered:

- Something that is on, and lies exactly over something that is off and has the same color, stays
  without dots. The whole area does, such as a photo over the same photo.
- See-through parts of something that is off can have dots if what is below is dithered. That is the
  whole area of a half see-through photo or SVG drawing, and the soft edges of a text.

Accepted: both are rare, and the colors are those of the display. Knowing what lies on top would
take another drawing for each layer.
Since: 17.3-1

## A proposal can still wait after it was applied

If the connection breaks right after Apply or after a Draft was made, the proposal stays in the
list. Its dialog then says that the dashboard already has all of it. A new one can be made twice.

Accepted: nothing is lost, and Discard removes it.
Since: 22.2b

## A broken picture in the dialog of a proposal

If the address of a drawn picture does not load, the browser shows a broken picture and not
the words "No picture".

Accepted: the list of changes is there, and opening the dialog again draws the picture again.
Since: 22.2b

## The same proposal can become two Drafts

If two administrators open the same proposal as a Draft at the same moment, both get one.

Accepted: nothing is lost, and one of them can be deleted.
Since: 22.2b

## A proposal for a dashboard that the open panel does not know yet

If a dashboard was made in another window since Studio was opened, a proposal for it has no Apply.
It can only be opened as a separate Draft.

Accepted: after Studio is loaded again, the proposal can be applied.
Since: 22.2b

## What the check for low contrast does not find

- Lines, shapes, codes, charts and the numbers in progress bars are not checked, nor is anything
  after the first 255 texts and icons of a dashboard.
- It uses typical colors of e-paper, not those of the exact display. In full color, it does not
  find colors that only become the same on the display.
- A text or icon with an outline is not checked, nor one that is turned by anything but a quarter
  turn, or about a half pixel. An icon is not checked if another one lies completely on it.
- A text with color marks is not checked if it can wrap or has a delimiter. Neither is an element of
  an Inklet without `y`, whose place depends on the one before it.
- Two colors in one text count together, so one unreadable word in a long text is not found.
- A text covered by an area of its own color counts as one that cannot be seen.
- It looks at the values of the moment, and runs only with a preview.
- The check for proposals of assistants does not include it.

Accepted: a missing warning is better than a wrong one, and no picture depends on it.
Since: 17.12

## An Inklet with `dithering: inherit` looks as if it had no setting

In the YAML tab an Inklet can have `dithering: inherit`. Its photos then follow what it is in, while
without the setting they start with dots. The properties show "Same as what it is in" for both.

Accepted: the properties never write it for an Inklet. Choosing On or Off and going back removes it.
Since: 17.3-2

## Dithering is not among the settings that several elements share

With several elements selected, the properties have no Dithering, and a template cannot decide it.

Accepted: a container or group around them sets it for all, except for an Image, which has its own.
Since: 17.3-2

## Comparing the colors draws the picture twice

While "Show without color handling" is on, Studio draws the picture a second time after each change,
from the same data. The new preview is shown when both are done, so it takes longer.

Accepted: only the user who compares waits, and the two pictures always belong together.
Since: 17.4

## Comparing the colors fills the store of temporary pictures twice as fast

The store holds 32 pictures for up to five minutes, those of the editor and those that OpenDisplay
is about to fetch for a send. With "Show without color handling" on, each change adds two. After 16
quick changes a picture that waits to be sent can be pushed out, and that send fails.

Accepted: without comparing, 32 changes do the same, and sending again works.
Since: 17.4

## The question before saving changes of an AI assistant can come again

After such a save, undo and redo can bring back a step that has the changes of the assistant. Saving
it asks again, and the version gets the mark again. The same happens after an edit during a save.

Accepted: the changes are in the dashboard, so one question too many is better than one too few.
Since: 22.2c

## A test picture that is open while the usual dashboard is turned

If the usual dashboard of a display gets another rotation, or OpenDisplay other colors, while a test
picture is shown, the picture stays as it was. **Send to …** draws it anew, so the display gets it
the right way up.

Accepted: choosing the picture again shows it as it is sent.
Since: 17.13-3

## A photo frame can change its picture when its folder changes

The place in the order is counted from the date and the number of pictures. When a picture is added
or removed, another one can be shown at the next drawing.

Accepted: nothing has to be stored, and all displays show the same picture.
Since: 17.11-1

## A photo frame leaves out some files of its folder

Pictures in subfolders, links to pictures and everything after the first 5,000 files are not shown.

Accepted: a link can lead out of the folders that Home Assistant serves, and 5,000 are enough.
Since: 17.11-1

## A photo frame that changes every hour, when the clock is changed

In the hour that comes twice, the picture stays for two hours. In the hour that is left out, one
picture is left out too. Where the clock does not change at a full hour, the next picture can come
some minutes late.

Accepted: this happens once a year each, and days still begin at midnight.
Since: 17.11-1

## A broken picture leaves Photo frame empty

The editor shows a warning. Replace or remove the damaged file, or wait for the next picture.

Accepted: Studio does not try other files when a picture fails to load.
Since: 17.11-3

## Photo frame changes on the display only when the dashboard is sent

Turn on automatic updates or schedule the dashboard to send it at the chosen interval.

Accepted: the display cannot read the media folder itself.
Since: 17.11-3

## Shades are less even if everything is dithered or OpenDisplay makes the colors

A fill such as gray has the same even dots everywhere only while Studio does the colors and the fill
is not dithered. With "Use only native colors" off, or **Dithering** on for the part, it has the dots
of the method like everything around it. Without a fitting `epaper-dithering`, OpenDisplay makes the
dots in its own way.

A fill over a photo of exactly the same color can keep the photo's dots instead of its own.

Accepted: the dots can be less even, and with "None" the shade can become lighter or darker.
Since: 17.5-1

## A color close to a shade can look different beside it

Only a color exactly a quarter, a half or three quarters between two colors of the display has the
even dots. One beside it, such as `#828282` next to `#808080`, has the dots of the method, and with
"None" it becomes black or white.

Accepted: other colors stay as they were. The color picker is to offer the exact ones (17.5-2).
Since: 17.5-1

## A very thin rectangle shows a solid color for a shade

The fill picker offers shades even when the rectangle is only one or two pixels wide or high.
Studio draws it as a line. Make both dimensions at least three pixels to see the dots.

Accepted: the picker does not check the drawn size of a rectangle.
Since: 17.5-2

## Some Inklet colors have no shades in the picker

Only a color option with the key `background` gets **Made of dots**. An Inklet that uses
another key for its background offers only the usual colors there. Inklet authors can use
the shared `background` option that `sdk.Look` reads as paper.

Accepted: the picker cannot tell how an Inklet draws its other colors.
Since: 17.5-3
