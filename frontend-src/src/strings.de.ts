import type { StringsOverride } from "./i18n";
import { timeAgo } from "./time-ago";

/** The switch of a display. Other texts name it. */
const keepUpToDate = "Aktuell halten";

const listOf = (count: number): string =>
  `Liste mit ${count} ${count === 1 ? "Dashboard" : "Dashboards"}`;

/**
 * The German text of the panel. Anything missing here is shown in English, so a
 * translator can finish it without breaking anything.
 */
export const german: StringsOverride = {
  common: {
    turnRight: "Um 90° nach rechts drehen",
    increase: "Erhöhen",
    decrease: "Verringern",
    cancel: "Abbrechen",
    close: "Schließen",
    apply: "Übernehmen",
    applying: "Wird übernommen…",
    nameTooLong: (most: number): string =>
      `Der Name ist zu lang. Er kann höchstens ${most} Zeichen haben.`,
    save: "Speichern",
    saving: "Wird gespeichert…",
  },

  commands: {
    group: "Gruppieren",
    ungroup: "Gruppierung aufheben",
    enterGroup: "Gruppe betreten",
    exitGroup: "Gruppe verlassen",
    convertWidget: "In Elemente umwandeln…",
    saveTemplate: "Als Vorlage speichern…",
    renameTemplate: "Umbenennen…",
    deleteTemplate: "Löschen…",
    exportGroup: "Als Datei exportieren",
    insertGroup: "Aus Datei einfügen…",
    deselect: "Auswahl aufheben",
    copy: "Kopieren",
    cut: "Ausschneiden",
    paste: "Einfügen",
    pasteHere: "Hier einfügen",
    duplicate: "Duplizieren",
    rename: "Umbenennen",
    save: "Dashboard speichern",
    toggleCode: "Zwischen Entwurf und ODL wechseln",
    tryDisplay: "Anderes Display testen",
    zoomIn: "Vergrößern",
    zoomOut: "Verkleinern",
    zoomReset: "Zoom zurücksetzen",
    showShortcuts: "Tastenkürzel",
    nudge: {
      left: "Nach links schieben",
      right: "Nach rechts schieben",
      up: "Nach oben schieben",
      down: "Nach unten schieben",
    },
    split: {
      columns: "Nebeneinander",
      rows: "Übereinander",
    },
    moveToRegion: {
      left: "In den Bereich links verschieben",
      right: "In den Bereich rechts verschieben",
      up: "In den Bereich darüber verschieben",
      down: "In den Bereich darunter verschieben",
    },
    undo: "Rückgängig",
    redo: "Wiederholen",
    delete: "Löschen",
    hide: "Ausblenden",
    show: "Einblenden",
    lock: "Sperren",
    unlock: "Entsperren",
    bringToFront: "In den Vordergrund",
    sendToBack: "In den Hintergrund",
    moveUp: "Eine Ebene nach vorn",
    moveDown: "Eine Ebene nach hinten",
    moveUpInOrder: "Nach oben verschieben",
    moveDownInOrder: "Nach unten verschieben",
    moveToStart: "An den Anfang verschieben",
    moveToEnd: "Ans Ende verschieben",
    align: {
      left: "Linksbündig ausrichten",
      center: "Horizontal zentrieren",
      right: "Rechtsbündig ausrichten",
      top: "Oben ausrichten",
      middle: "Vertikal zentrieren",
      bottom: "Unten ausrichten",
    },
    distribute: {
      horizontal: "Gleichmäßig verteilen, von links nach rechts",
      vertical: "Gleichmäßig verteilen, von oben nach unten",
    },
    selectAll: "Alles auswählen",
    matchSize: { width: "Gleiche Breite", height: "Gleiche Höhe" },
    cannotTurn:
      "Das lässt sich nicht drehen: Es ist gesperrt, in einer automatischen Anordnung, hat die ganze Breite oder Höhe, oder ein Ausdruck bestimmt die Drehung.",
    matchSizeOf: {
      width: (name: string): string => `So breit wie ${name}`,
      height: (name: string): string => `So hoch wie ${name}`,
    },
  },

  app: {
    deleteElementsTitle: (count: number): string =>
      `${count} Elemente löschen?`,
    deleteContainerBody:
      "Das entfernt den Container und alles darin. Mit „Rückgängig“ lässt es sich wiederherstellen.",
    exportFailed: "Das Dashboard konnte nicht exportiert werden",
    importFailed: "Die Datei konnte nicht gelesen werden",
    notADashboardFile: "Das ist keine Dashboard-Datei",
    importStopped:
      "Das Dashboard wurde nicht importiert, weil du mit etwas anderem weitergemacht hast. " +
      "Du kannst die Datei noch einmal auswählen.",
    fileTooNew:
      "Die Datei stammt aus einer neueren Version von Studio. Aktualisiere Studio und versuche es dann noch einmal.",
    fileTooLarge: (size: string): string =>
      `Die Datei ist zu groß. Sie darf höchstens ${size} groß sein.`,
    contentTooLarge: (size: string): string =>
      `Die Datei enthält zu viel. Der Inhalt darf höchstens ${size} groß sein.`,
    invalidFallbackSize: (name: string) =>
      `${name}.widget.fallbackSize: Breite und Höhe müssen ganze Zahlen von 1 bis 4096 sein`,
    fileTooDeep: "Die Datei ist zu tief verschachtelt",
    notAJsonFile: "Die Datei ist keine JSON-Datei",
    notAYamlFile: "Die Datei ist keine YAML-Datei",
    numberNotFinite:
      "Die Datei enthält eine Zahl, die zu groß oder keine Zahl ist",
    fileIsBasic:
      "Die Datei enthält ein einfaches Dashboard, dieses ist ein erweitertes. Erstelle daraus ein neues Dashboard mit „Importieren“ in der Liste der Dashboards.",
    fileIsAdvanced:
      "Die Datei enthält ein erweitertes Dashboard, dieses ist ein einfaches. Erstelle daraus ein neues Dashboard mit „Importieren“ in der Liste der Dashboards.",
    fileHasNoMode:
      "Die Datei stammt aus einer älteren Version von Studio und sagt nicht, für welchen Editor sie ist. Sie kann daher kein einfaches Dashboard ersetzen. Erstelle daraus ein neues erweitertes Dashboard mit „Importieren“ in der Liste der Dashboards.",
    fileLostGrid:
      "Die Datei stammt aus einer älteren Version von Studio, die das Raster eines einfachen Dashboards nicht gespeichert hat. Erstelle daraus ein neues erweitertes Dashboard mit „Importieren“ in der Liste der Dashboards.",
    addressStays:
      "Ein Widget verwendet von sich aus eine Webadresse, daher lässt sie sich nicht weglassen. Importiere die Datei noch einmal und behalte die Adresse, oder brich ab.",
    entityDoesNotFit:
      "Eine gewählte Entität passt nicht zu allem, was sie verwendet. Es wurde nichts importiert. Importiere die Datei noch einmal und wähle eine andere.",
    entityNotHere:
      "Eine gewählte Entität gibt es nicht mehr in Home Assistant. Es wurde nichts importiert. Importiere die Datei noch einmal.",
    choiceNotInFile:
      "Die Auswahl passt nicht zur Datei. Importiere sie noch einmal.",
    tooManyAddresses: (limit: number): string =>
      `Die Datei hat mehr als ${limit} verschiedene Webadressen. ` +
      "So viele kann niemand prüfen, daher lässt sie sich nicht importieren.",
    imported: (count: number): string => `${count} Elemente importiert`,
    loading: "OpenDisplay Studio wird geladen…",
    loadFailed: "OpenDisplay Studio konnte nicht geladen werden",
    createFailed: "Das Dashboard konnte nicht erstellt werden",
    mayBeCreated:
      "Es kam keine Antwort. Das Dashboard ist vielleicht schon in der Liste. Schließe dies und sieh dort nach, bevor du es erneut versuchst.",
    mayBeCreatedListOld:
      "Es kam keine Antwort. Das Dashboard ist vielleicht schon gespeichert, und die Liste konnte nicht geladen werden. Lade die Seite neu und sieh dort nach, bevor du es erneut versuchst.",
    sendFailed: "Das Dashboard konnte nicht an das Gerät gesendet werden",
    saveUnconfirmed:
      "Speichern konnte nicht bestätigt werden. Deine Änderungen sind noch da. Versuche es erneut.",
    saveFailed: "Das Dashboard konnte nicht gespeichert werden",
    layoutDoesNotFit:
      "Das Layout passt nicht auf das Display. Mit diesen Abständen und diesem Rand läge ein Widget zu weit außerhalb oder ein Bereich hätte keinen Platz. Nimm weniger Spalten, Zeilen oder geteilte Bereiche oder verkleinere „Abstand“ oder „Äußerer Rand“.",
    modeIsFixed:
      "Ein Dashboard bleibt immer im einfachen oder im erweiterten Editor. Erstelle für den anderen Editor ein neues Dashboard.",
    dashboardChanged:
      "Dieses Dashboard wurde an anderer Stelle geändert oder gelöscht. Lade die Seite neu, um den aktuellen Stand zu sehen.",
    newerLoaded:
      "Dieses Dashboard wurde inzwischen an anderer Stelle gespeichert, daher wurde deine Änderung nicht gespeichert. Du siehst jetzt die neueste Version. Prüfe sie und mache deine Änderung noch einmal.",
    newerIsBroken:
      "Dieses Dashboard wurde inzwischen an anderer Stelle gespeichert, daher wurde deine Änderung nicht gespeichert. Die neueste Version lässt sich hier nicht öffnen. Wähle sie aus, um zu sehen, was du tun kannst.",
    deleteFailed: "Das Dashboard konnte nicht gelöscht werden",
    renameFailed: "Das Dashboard konnte nicht umbenannt werden",
    duplicateFailed: "Das Dashboard konnte nicht dupliziert werden",
    copyAsAdvancedFailed:
      "Das Dashboard konnte nicht als „Erweitert“ kopiert werden",
    settingsFailed:
      "Die Dashboard-Einstellungen konnten nicht aktualisiert werden",
    previewFailed: "Die Vorschau konnte nicht gerendert werden",
    renameEmpty: "Der Dashboard-Name darf nicht leer sein",
    discardChanges: "Ungespeicherte Änderungen am Dashboard verwerfen?",
    unsupportedPrimitive: (type: string): string =>
      `Nicht unterstützter Primitiv-Typ: ${type || "(leer)"}`,
    confirmRemoval: "Entfernen bestätigen",
    deleteElementTitle: (name: string): string => `${name} löschen?`,
    deleteElementBody:
      "Das Element wird aus dem Dashboard entfernt. Mit Rückgängig kannst du es wiederherstellen.",
    deleteElement: "Element löschen",
  },

  conflict: {
    eyebrow: "Nicht gespeichert",
    newerTitle: "Es gibt eine neuere Version",
    newerBody: (time: string): string =>
      `Dieses Dashboard wurde an anderer Stelle gespeichert, ` +
      `nachdem du es geöffnet hast${time && ` (${time})`}. ` +
      "Was soll mit deinen Änderungen geschehen?",
    brokenBody: (time: string, reason: string): string =>
      `Dieses Dashboard wurde an anderer Stelle gespeichert, ` +
      `nachdem du es geöffnet hast${time && ` (${time})`}. ` +
      `Die neuere Version lässt sich hier nicht öffnen: ${reason}`,
    deletedTitle: "Dieses Dashboard wurde gelöscht",
    deletedBody:
      "Es wurde an anderer Stelle gelöscht, nachdem du es geöffnet hast. Deine Version gibt es nur noch in diesem Fenster.",
    open: "Neuere Version öffnen",
    openHelp: "Deine ungespeicherten Änderungen hier gehen verloren.",
    copy: "Meine Version als Kopie speichern",
    copyHelp:
      "Beide Versionen bleiben erhalten. Du machst in der Kopie weiter.",
    copyDeletedHelp: "Deine Version wird zu einem neuen Dashboard.",
    overwrite: "Neuere Version überschreiben",
    overwriteHelp:
      "Was an anderer Stelle gespeichert wurde, bleibt in den früheren Versionen.",
    keepEditing: "Weiter bearbeiten",
    changedAgain:
      "Das Dashboard wurde noch einmal an anderer Stelle gespeichert, daher wurde nichts überschrieben.",
    savedAsCopy: (name: string): string => `Als „${name}“ gespeichert`,
  },

  delivery: {
    delivered: "Das Bild ist auf dem Display",
    unconfirmed: "Gesendet. OpenDisplay meldet nicht, ob es angekommen ist",
    asksForSources: (names: string): string =>
      `Das Display bittet um Quellen für: ${names}`,
    replacesNewer: "Danach ersetzt es das neuere Bild auf dem Display",
    reasons: {
      expired: "Das Display ist nicht rechtzeitig aufgewacht",
      not_delivered: "OpenDisplay konnte es nicht übertragen",
      replaced: "Ein neueres Bild hat seinen Platz eingenommen",
      lost: "OpenDisplay hat es nicht mehr, zum Beispiel nach einem Neuladen",
    },
    own: {
      replaced:
        "Nicht gesendet: Ein neuerer Sendevorgang dieses Dashboards hat diesen ersetzt",
      waiting: (until: string): string =>
        "Das Display schläft. " +
        `Das Bild wartet und wird übertragen, sobald das Display aufwacht, spätestens ${until}`,
      arrived: (time: string): string =>
        `Das wartende Bild ist angekommen (${time})`,
      dropped: (why: string): string =>
        `Das wartende Bild hat das Display nicht erreicht: ${why}`,
      unknown:
        "OpenDisplay hat nicht gemeldet, ob das wartende Bild angekommen ist",
    },
    other: (name: string) => ({
      replaced: `Inzwischen wurde ein neueres Bild an dieses Display gesendet: Dashboard „${name}“`,
      waiting: (until: string): string =>
        `Das Dashboard „${name}“ wartet auf dieses Display. ` +
        `Es wird übertragen, sobald das Display aufwacht, spätestens ${until}`,
      arrived: (time: string): string =>
        `Das Dashboard „${name}“ ist auf diesem Display angekommen (${time})`,
      dropped: (why: string): string =>
        `Das Dashboard „${name}“ hat dieses Display nicht erreicht: ${why}`,
      unknown:
        `OpenDisplay hat nicht gemeldet, ob das Dashboard „${name}“ ` +
        "auf diesem Display angekommen ist",
    }),
    message: {
      replaced:
        "Inzwischen wurde ein neueres Bild an dieses Display gesendet: eine Nachricht",
      waiting: (until: string): string =>
        "Eine Nachricht wartet auf dieses Display. " +
        `Sie wird übertragen, sobald das Display aufwacht, spätestens ${until}`,
      arrived: (time: string): string =>
        `Eine Nachricht ist auf diesem Display angekommen (${time})`,
      dropped: (why: string): string =>
        `Eine Nachricht hat dieses Display nicht erreicht: ${why}`,
      unknown:
        "OpenDisplay hat nicht gemeldet, ob eine Nachricht auf diesem Display angekommen ist",
    },
    card: {
      replaced: "Inzwischen wurde ein neueres Bild an dieses Display gesendet",
      waiting: (until: string): string =>
        "Die Karte mit den Zahlen wartet auf dieses Display. " +
        `Sie wird übertragen, sobald das Display aufwacht, spätestens ${until}`,
      arrived: (time: string): string =>
        `Die Karte mit den Zahlen ist angekommen (${time})`,
      dropped: (why: string): string =>
        `Die Karte mit den Zahlen hat das Display nicht erreicht: ${why}`,
      unknown:
        "OpenDisplay hat nicht gemeldet, ob die Karte mit den Zahlen angekommen ist",
    },
  },

  displays: {
    none: "Studio hat kein Display gefunden. Füge deins in Home Assistant hinzu. Displays in der Nähe erscheinen dort von selbst. Es steht hier, sobald Home Assistant es einmal erreicht hat.",
    openIntegrations: "Integrationen öffnen",
    /** From one display to the list. */
    back: "Alle Displays",
    /** Asked before input that is not saved goes away. */
    leave: (display: string): string =>
      `Etwas, das du für ${display} geändert hast, ist nicht gespeichert. Trotzdem verlassen?`,
    leaveSaving: "Die Änderung wird noch gespeichert. Trotzdem verlassen?",
    gone: (display: string): string =>
      `${display} gibt es in Home Assistant nicht mehr.`,
    goneUnsaved: (display: string): string =>
      `${display} gibt es in Home Assistant nicht mehr. ` +
      "Was du dafür noch nicht gespeichert hattest, ist verloren.",
    lost: (display: string): string =>
      `Was du für ${display} noch nicht gespeichert hattest, ist verloren.`,
    loading: "Displays werden geladen…",
    loadFailed:
      "Home Assistant sagt Studio gerade nichts über die Displays. Studio fragt von selbst erneut.",
    unreadable:
      "Studio kann seine Datei mit den Einstellungen der Displays nicht lesen. Deshalb hält es keins aktuell, und hier lässt sich nichts ändern. Die Datei bleibt, wie sie ist. Stelle opendisplay_studio.schedules aus einem Backup wieder her und starte Home Assistant neu.",
    pausesUnreadable:
      "Studio kann seine Datei mit den Pausen der Displays nicht lesen. Deshalb ist keins pausiert, und es lässt sich keins pausieren oder fortsetzen. Die Datei bleibt, wie sie ist. Stelle opendisplay_studio.pauses aus einem Backup wieder her und starte Home Assistant neu.",
    damaged:
      "Die gespeicherten Einstellungen dieses Displays sind unbrauchbar. Deshalb hält Studio es nicht aktuell. Wähle sie neu.",
    /** In the list. The display itself says which ones and what to do. */
    damagedInList: "Manche Einstellungen sind unbrauchbar",
    unreachable: "Gerade nicht erreichbar",
    power: {
      battery: "Batterie",
      external: "Kabel",
      unknown: "Stromquelle unbekannt",
    },
    pause: {
      open: "Updates pausieren",
      withoutEnd: "Bis ich fortsetze",
      until: (time: string): string => `Pausiert bis ${time}`,
      untilResumed: "Pausiert, bis du fortsetzt",
      resume: "Fortsetzen",
      change: "Ändern",
      changePause: "Pause ändern",
      fromNow: "Die Zeit zählt ab jetzt.",
      effect:
        "Das Display behält, was es zeigt. Von Hand kannst du weiter etwas senden.",
      mayArrive: "Ein Bild, das schon unterwegs ist, kann noch ankommen.",
      limits: "Andere Apps, die OpenDisplay nutzen, sind nicht pausiert.",
      refused: "Diese Pause ist nicht möglich. Es wurde nichts geändert.",
      afterSend: (display: string): string =>
        `${display} ist pausiert. ` +
        "Dieses Bild bleibt, bis die Pause endet oder du ein anderes sendest.",
      willKeep: (display: string): string =>
        `${display} ist pausiert. ` +
        "Wenn du dieses Dashboard sendest, geht es trotzdem hinaus und bleibt, " +
        "bis die Pause endet. " +
        "Danach hält Studio das Display damit aktuell.",
      kept: (display: string): string =>
        `${display} ist pausiert. ` +
        "Sobald die Pause endet, hält Studio es mit diesem Dashboard aktuell. " +
        "Ändern kannst du das in den Einstellungen unter Displays.",
    },
    dashboard: "Übliches Dashboard",
    choose: "Dashboard wählen",
    noUsual: "Kein übliches Dashboard",
    noneFits:
      "Noch passt kein Dashboard zu diesem Display. Erstelle eins dafür, markiere es als fertig und speichere es.",
    sizeUnknown:
      "Home Assistant muss das Display erst erreichen. Dann kennt Studio seine Größe und weiß, welche Dashboards passen.",
    draft: (name: string): string => `${name} (Entwurf)`,
    broken: (name: string): string => `${name} (defekt)`,
    otherSize: (name: string): string => `${name} (andere Größe)`,
    deleted: "Ein gelöschtes Dashboard",
    automatic: keepUpToDate,
    lastUpdate: "Letzte Aktualisierung",
    never: "Noch keine von Studio",
    next: "Nächste Aktualisierung",
    whenNeeded: (longest: string): string =>
      `Wenn sich im Dashboard etwas ändert. Längster Abstand: ${longest}.`,
    whenNeededInTurn: (longest: string): string =>
      "Wenn sich im Dashboard etwas ändert oder ein anderes an der Reihe ist. " +
      `Längster Abstand: ${longest}.`,
    list: {
      count: listOf,
      stays: "Bis eine Regel weiterschaltet",
      turn: (time: string): string =>
        time ? `Jetzt an der Reihe, bis ${time}` : "Jetzt an der Reihe",
      turnOf: (dashboard: string, time: string): string =>
        `An der Reihe: ${dashboard}${time ? ` bis ${time}` : ""}`,
      nothingMovesOn: "Von hier schaltet noch nichts weiter.",
      addNextRule: "Regel für das nächste Dashboard hinzufügen",
      aboutPictures: (count: number, shown: string): string =>
        `Der Wechsel kostet etwa ${shown} ${count === 1 ? "Bild" : "Bilder"} am Tag. ` +
        "Mit weniger davon hält eine Batterie länger.",
      lessThanOne: "Der Wechsel kostet weniger als ein Bild am Tag.",
      goesOn: "Mit der nächsten Aktualisierung geht die Liste weiter.",
      stopped: `Solange „${keepUpToDate}“ aus ist, geht die Liste nicht von selbst weiter.`,
      passedOver:
        "Dieses wird übersprungen, solange es nicht gezeigt werden kann.",
      unknown: "Ein unbekanntes Dashboard (gelöscht, defekt oder neu)",
      noneShown: "Keins davon kann gezeigt werden.",
      showOne: "Nur eins zeigen",
      showOneHelp:
        "Die Liste bleibt erhalten, und du kannst sie wieder verwenden.",
      kept: (count: number): string =>
        `Dieses Display hat auch eine ${listOf(count)}. Sie bleibt erhalten.`,
      useAgain: "Liste wieder verwenden",
      makeNew: "Mehrere im Wechsel zeigen",
      edit: "Liste bearbeiten",
      allowUpdates: (interval: string): string =>
        `Abstand von ${interval} erlauben`,
      showFor: (time: string): string => `Für ${time} zeigen`,
      showAllFor: (time: string): string =>
        `Jedes für mindestens ${time} zeigen`,
      shorterTurn: (dashboard: string, time: string, wanted: string): string =>
        `Noch nicht geändert: Für ${dashboard} ist weniger eingestellt (${time}) als ${wanted}.`,
      page: {
        help: "Jedes Dashboard wird so lange gezeigt, wie du angibst, von oben nach unten. Danach beginnt die Liste von vorn.",
        helpStays:
          "Jedes Dashboard wird so lange gezeigt, wie du angibst, von oben nach unten. Eins ohne Zeit bleibt, bis eine Regel weiterschaltet.",
        dashboard: (place: number): string => `Dashboard ${place}`,
        time: (dashboard: string): string => `Wie lange: ${dashboard}`,
        unit: (dashboard: string): string => `Einheit: ${dashboard}`,
        units: {
          minutes: "Minuten",
          hours: "Stunden",
        },
        up: (dashboard: string): string => `Nach oben: ${dashboard}`,
        down: (dashboard: string): string => `Nach unten: ${dashboard}`,
        remove: (dashboard: string): string => `Entfernen: ${dashboard}`,
        add: "Dashboard hinzufügen",
        tooFew: "Eine Liste braucht mindestens 2 Dashboards.",
        full: "Eine Liste kann höchstens 20 Dashboards haben.",
        tooMany:
          "Eine Liste kann höchstens 20 Dashboards haben. Entferne einige davon.",
        wrongAmount: (first: string, last: string): string =>
          `Gib eine ganze Zahl von ${first} bis ${last} ein.`,
        tooShort: (dashboard: string, time: string, shortest: string): string =>
          `${dashboard}: Zu kurz (${time}). Der kürzeste Abstand dieses Displays: ${shortest}.`,
        allows: (interval: string): string =>
          `Wenn du speicherst, wird der kürzeste Abstand dieses Displays: ${interval}.`,
        missing:
          "Dieses Dashboard ist hier nicht bekannt. Wähle ein anderes oder lade die Seite neu.",
        begins:
          "Wenn du speicherst, zeigt das Display diese Liste statt seines üblichen Dashboards.",
        endsRules:
          "Gerade läuft eine Regel. Wenn du speicherst, enden alle laufenden Regeln.",
        needsRule:
          "Dafür braucht es eine Regel, die zum nächsten Dashboard geht.",
        addRuleLater:
          "Nach dem Speichern kannst du sie auf der Seite dieses Displays hinzufügen.",
        needsUpdates:
          `Solange „${keepUpToDate}“ aus ist, geht die Liste nicht von selbst weiter. ` +
          "Der Schalter ist auf der Seite dieses Displays.",
        changed:
          "Das wurde inzwischen anderswo geändert. Wenn du speicherst, gilt deine Liste.",
        oneRefused: (text: string): string =>
          `Eins der Dashboards, die du hinzugefügt hast, geht nicht. ${text}`,
        notConnected:
          "Home Assistant antwortet gerade nicht. Deshalb lässt sich die Liste nicht speichern. Deine Eingaben bleiben hier.",
      },
    },
    more: "Mehr",
    shortest: "Kürzester Abstand",
    longest: "Längster Abstand",
    byDefault: (duration: string): string => `Standard (${duration})`,
    intervalHelp:
      "Zwischen zwei Aktualisierungen wartet Studio mindestens den kürzesten Abstand. Nach dem längsten prüft es das Dashboard auch dann, wenn sich scheinbar nichts geändert hat. Dasselbe Bild wird nicht noch einmal gesendet.",
    batteryWarning: (sparing: string): string =>
      `Ein kürzester Abstand unter ${sparing} leert die Batterie schneller.`,
    maybeBatteryWarning: (sparing: string): string =>
      "Home Assistant weiß nicht, woher dieses Display seinen Strom hat. " +
      `Ein kürzester Abstand unter ${sparing} leert eine Batterie schneller.`,
    battery: {
      low: (level: number | null): string =>
        level === null ? "Batterie schwach" : `Batterie schwach (${level} %)`,
      markLabel: "Schwache Batterie anzeigen",
      markHelp:
        "Eine kleine Batterie oben rechts im Bild, ab 15 % und bis sie wieder 20 % hat.",
    },
    pictureSettingsDamaged: ({ isLoaded, battery }): string => {
      const problem =
        "Studio kann nicht alle gespeicherten Einstellungen für die Bilder dieses Displays verwenden. Bis du sie neu speicherst, hält es für den Rahmen nichts frei.";
      const pixels = isLoaded
        ? "Öffne „Mehr“, prüfe die Pixel, die der Rahmen verdeckt,"
        : "Sobald Home Assistant das Display erreicht, öffne „Mehr“, prüfe die Pixel, die der Rahmen verdeckt,";
      const mark = battery
        ? " und ob eine schwache Batterie angezeigt wird,"
        : "";
      return `${problem} ${pixels}${mark} und speichere.`;
    },
    margins: {
      title: "Vom Rahmen verdeckt",
      how: "Gib ein, wie viele Pixel der Rahmen an jeder Kante verdeckt. Drehe die Zeichnung mit den Pfeilen, bis sie so hängt wie dein Display.",
      effect:
        "Dashboards auf diesem Display werden etwas kleiner, damit nichts verdeckt ist.",
      noAnswer:
        "Es kam keine Antwort. Deshalb weiß Studio nicht, ob das gespeichert wurde. Wenn ja, verschwindet diese Meldung, sobald Home Assistant wieder da ist. Bleibt sie stehen, speichere noch einmal.",
      unreachable:
        "Home Assistant muss das Display erst erreichen, bevor du das ändern kannst.",
      top: "Oben",
      right: "Rechts",
      bottom: "Unten",
      left: "Links",
      tooWide: (most: number): string =>
        `Links und rechts dürfen zusammen höchstens ${most} Pixel sein.`,
      tooHigh: (most: number): string =>
        `Oben und unten dürfen zusammen höchstens ${most} Pixel sein.`,
      refused:
        "Diese Pixel passen nicht zum Display. Es wurde nichts geändert.",
    },
    testPictures: {
      title: "Testbilder",
      name: "Testbild",
      intro:
        "Sieh dir an, was dieses Display zeigen kann. Gesendet wird erst, wenn du auf den Knopf drückst.",
      kinds: {
        colors: "Farben",
        shades: "Graustufen",
        text: "Text",
        edges: "Ränder",
      },
      help: {
        colors: "Jede Farbe dieses Displays, jeweils als ganze Fläche.",
        shades: "Von Schwarz nach Weiß. So sehen Fotos hier aus.",
        text: "Suche die kleinste Größe, die du von deinem üblichen Platz aus lesen kannst.",
        edges:
          "Suche an jeder Kante die kleinste Zahl, deren Linie du siehst. Trage sie unter „Vom Rahmen verdeckt“ ein.",
      },
      besideFrame: "Neben dem Rahmen",
      besideFrameHelp:
        "Du solltest die äußere Linie an allen vier Seiten sehen.",
      picture: (kind: string): string => `Testbild: ${kind}`,
      replaces:
        "Es ersetzt das Bild auf dem Display bis zur nächsten Aktualisierung.",
      send: (display: string): string => `An ${display} senden`,
      sent: "Gesendet. Ein schlafendes Display kann einige Minuten brauchen.",
    },
    quietHours: "Ruhezeit",
    quietFrom: "Von",
    quietTo: "Bis",
    quietHelp:
      "In dieser Zeit aktualisiert Studio den Inhalt nicht. Regeln und der Wechsel der Dashboards laufen weiter. Was du oder eine Automation sendet, geht trotzdem hinaus.",
    quietSame: "Wähle ein Ende, das nicht dem Beginn gleicht.",
    studioOnly: "Nur Studio",
    studioOnlyHelp:
      "Diese Grenzen gelten nur für Studio. Andere Apps und Automationen, die ein Bild mit OpenDisplay senden, hält das nicht auf. Studio sendet spätestens nach dem längsten Abstand über deren Bild, außer das Display ist pausiert.",
    waiting: {
      other: (name: string): string => `„${name}“ wartet auf dieses Display.`,
      at: (time: string): string => `Etwa ${time}.`,
      minimum_interval: (shortest: string): string =>
        `Das Display wurde vor kurzem aktualisiert. Kürzester Abstand: ${shortest}.`,
      uploading: "Ein anderes Bild ist gerade auf dem Weg zum Display.",
      queued_picture:
        "Das Display schläft, und ein früher gesendetes Bild wartet darauf. Das geht zuerst.",
      automation: "Zuerst geht ein Bild, das eine Automation angefordert hat.",
      quiet_hours: "Das Display hat gerade Ruhezeit.",
      paused: "Nach der Pause.",
      other_display: "Studio aktualisiert zuerst ein anderes Display.",
      retry:
        "Der letzte Versuch ist fehlgeschlagen. Studio versucht es erneut.",
      starting:
        "Home Assistant ist gerade gestartet. Studio wartet, bis alles da ist.",
      display_unavailable:
        "Home Assistant erreicht das Display nicht. Studio macht weiter, sobald es wieder da ist.",
      display_size:
        "Das Dashboard passt nicht mehr: Das Display wurde gedreht oder hat eine andere Größe. Ändere das Dashboard oder wähle ein anderes.",
      dashboard_missing:
        "Das Dashboard wurde gelöscht. Das Display behält sein Bild, bis du ein anderes wählst.",
      dashboard_draft:
        "Das Dashboard ist ein Entwurf. Markiere es als fertig und speichere es, dann macht Studio weiter.",
      dashboard_broken:
        "Das Dashboard ist defekt. In der Liste der Dashboards steht, was damit nicht stimmt.",
      unknown: "Eine Aktualisierung wartet.",
    },
    failures: {
      display_unknown: "OpenDisplay kennt dieses Display nicht mehr.",
      display_unavailable:
        "Home Assistant erreicht das Display gerade nicht. Deshalb kann Studio nicht sagen, ob das Dashboard passt. Versuche es erneut, sobald es wieder da ist.",
      display_size:
        "Das Dashboard hat eine andere Größe als das Display. Wähle eins, das dafür gemacht ist.",
      dashboard_unknown: "Dieses Dashboard wurde gelöscht.",
      dashboard_draft:
        "Dieses Dashboard ist ein Entwurf. Markiere es zuerst als fertig.",
      dashboard_broken:
        "Dieses Dashboard ist defekt und kann nicht gezeigt werden.",
      invalid_schedule:
        "Diese Einstellungen passen nicht zusammen. Es wurde nichts geändert.",
      turn_too_short:
        "Eins dieser Dashboards wäre schon vorbei, bevor das Display wieder aktualisiert werden darf. Wähle dafür eine längere Zeit oder für das Display einen kürzeren Abstand.",
      save_unconfirmed:
        "Studio konnte nicht prüfen, ob das gespeichert wurde. Lade die Seite neu, um zu sehen, was gespeichert ist.",
    },
    coming: {
      title: "Heute noch",
      next: (change: string): string => `Als Nächstes: ${change}`,
      about: (time: string): string => `gegen ${time}`,
      probably: (what: string): string => `wahrscheinlich ${what}`,
      backTo: (dashboard: string): string => `zurück zu ${dashboard}`,
      byRule: (rule: string): string => `(Regel ${rule})`,
      afterPause: "(nach der Pause)",
      pauseEnds: "die Pause endet",
      inTurn: (time: string): string =>
        time ? `im Wechsel bis ${time}` : "im Wechsel für den Rest des Tages",
      afterThat: (what: string): string => `· danach ${what}`,
      nothing: "Heute nichts mehr.",
      untilResumed: "Nichts, bis du fortsetzt.",
      othersNotListed:
        "Regeln, die auf etwas anderes warten, stehen nicht in der Liste.",
      mayBeMore: "Vielleicht kommt heute noch mehr.",
    },
    message: {
      name: "Eine Nachricht",
      isShown: (time: string): string =>
        `Eine Nachricht wird bis ${time} gezeigt.`,
      isWaiting: "Eine Nachricht wartet auf dieses Display.",
      backTo: "zurück zur Nachricht",
      inPause:
        "Das Display ist pausiert. Deshalb ändert sich erst nach der Pause, was es zeigt.",
      chooseUsual: "Wähle ein übliches Dashboard, um die Nachricht zu beenden.",
      usualNotShown:
        "Das übliche Dashboard kann gerade nicht gezeigt werden. Wähle oben ein anderes, um die Nachricht zu beenden.",
      endsWithSave:
        "Wenn du speicherst, endet die Nachricht, und alle laufenden Regeln enden auch.",
    },
    rules: {
      title: "Regeln",
      unnamed: "Regel ohne Namen",
      showsFor: (dashboard: string, duration: string): string =>
        `Zeigt ${dashboard} ${duration} lang`,
      showsUntil: (dashboard: string, time: string): string =>
        `Zeigt ${dashboard} bis ${time}`,
      shows: (dashboard: string): string =>
        `Zeigt ${dashboard}, bis etwas anderes das ändert`,
      usualFor: (duration: string): string =>
        `Zeigt ${duration} lang wieder das übliche Dashboard`,
      usualUntil: (time: string): string =>
        `Zeigt bis ${time} wieder das übliche Dashboard`,
      usual: "Zeigt wieder das übliche Dashboard",
      moves: {
        next: "Geht zum nächsten Dashboard",
        previous: "Geht zum vorherigen Dashboard",
      },
      otherShow: "Ändert, was das Display zeigt",
      deletedDashboard: "ein gelöschtes Dashboard",
      someDashboard: "ein Dashboard",
      runningUntil: (dashboard: string, time: string): string =>
        `${dashboard} bis ${time}`,
      runningDashboard: "Ein Dashboard",
      runs: (dashboard: string, time: string): string => {
        const rule = dashboard ? `Eine Regel für „${dashboard}“` : "Eine Regel";
        return `${rule} läuft ${time ? `bis ${time}` : "gerade"}.`;
      },
      startedBy: (starts: string): string => `Startet durch: ${starts}`,
      otherStart: "etwas in Home Assistant",
      runsNow: "Läuft gerade",
      showUsual: "Übliches Dashboard zeigen",
      chooseUsual: "Wähle ein übliches Dashboard, um diese Regel zu beenden.",
      usualNotShown:
        "Das übliche Dashboard kann gerade nicht gezeigt werden. Wähle oben ein anderes, um diese Regel zu beenden.",
      serverTimes: "Diese Zeiten sind die von Home Assistant.",
      inPause:
        "Das Display ist pausiert. Deshalb ändert eine Regel erst nach der Pause, was es zeigt.",
      add: "Regel hinzufügen",
      example:
        "Eine Regel zeigt ein anderes Dashboard, wenn etwas passiert. Zum Beispiel: Morgen von 6:00 bis 9:00 zeigen, oder Wäsche 10 Minuten lang, wenn die Waschmaschine fertig ist.",
      edit: "Bearbeiten",
      remove: "Löschen",
      removeTitle: "Diese Regel löschen?",
      removeBody: (rule: string): string =>
        `„${rule}“ ändert dann nicht mehr, was das Display zeigt. ` +
        "Das kann nicht rückgängig gemacht werden.",
      removeConfirm: "Regel löschen",
      about: (rule: string, text: string): string => `Regel „${rule}“: ${text}`,
      damaged:
        "Studio kann diese Regel nicht verwenden. Deshalb tut sie nichts. Sie lässt sich nur löschen.",
      triggerRefused: (words?: string): string => {
        const text =
          "Home Assistant akzeptiert etwas nicht, das diese Regel starten soll. Davon startet sie nicht. Wähle es neu.";
        return words ? `${text} Home Assistant meldet: „${words}“` : text;
      },
      tooOften: (time: string): string => {
        const end = time ? `Bis ${time}` : "Vorerst";
        return `${end} ignoriert, weil sie das Display 12-mal in einer Stunde ändern wollte.`;
      },
      unknownProblem:
        "Diese Regel hat ein Problem, das diese Seite nicht kennt. Lade die Seite neu.",
      problems: {
        no_normal_dashboard:
          "Dieses Display hat kein übliches Dashboard, das es wieder zeigen könnte. Wähle oben eins.",
        no_list:
          "Dieses Display nutzt keine Liste von Dashboards. Deshalb gibt es kein nächstes oder vorheriges.",
        trigger_missing:
          "Etwas, das diese Regel startet, gibt es in Home Assistant nicht mehr oder ist dort deaktiviert. Füge es wieder hinzu, aktiviere es oder wähle etwas anderes, das die Regel startet.",
        dashboard_unknown:
          "Das Dashboard wurde gelöscht. Deshalb hat diese Regel kein Dashboard, das sie zeigen kann. Wähle ein anderes für sie.",
        dashboard_draft:
          "Das Dashboard ist ein Entwurf. Markiere es als fertig und speichere es, dann funktioniert die Regel.",
        dashboard_broken:
          "Das Dashboard ist defekt. In der Liste der Dashboards steht, was damit nicht stimmt.",
        display_size:
          "Das Dashboard hat eine andere Größe als das Display. Ändere das Dashboard oder wähle ein anderes für diese Regel.",
      },
      failures: {
        no_normal_dashboard:
          "Dieses Display hat noch kein übliches Dashboard. Wähle zuerst eins.",
        invalid_rule:
          "Studio kann diese Regel nicht speichern. Es wurde nichts geändert.",
        invalid_trigger:
          "Home Assistant akzeptiert nicht, was diese Regel startet. Es wurde nichts geändert.",
        rule_changed:
          "Diese Regel wurde inzwischen geändert. Deshalb wurde nichts gespeichert. Bearbeite sie noch einmal.",
        rule_unknown: "Diese Regel wurde schon gelöscht.",
        too_many_rules:
          "Ein Display kann höchstens 20 Regeln haben. Lösche zuerst eine davon.",
      },
      page: {
        title: "Regel bearbeiten",
        titleNew: "Neue Regel",
        starts: "Was sie startet",
        startsHelp:
          "Zum Beispiel eine Uhrzeit oder eine Tür, die sich öffnet. Home Assistant nennt das einen Auslöser. Wenn du mehrere wählst, startet jeder davon die Regel.",
        atTime: "Zu einer Uhrzeit",
        onButton: "Eine Taste an diesem Display",
        whichButton: "Welche Taste?",
        onArea: "Eine Touch-Fläche",
        bySwipe: "Wischen",
        startAdded: (name: string): string =>
          `„${name}“ startet diese Regel. Unten kannst du das ändern.`,
        loadingPicker: "Lädt, was eine Regel starten kann…",
        pickerMissing:
          "Die Liste, was eine Regel starten kann, wurde nicht von Home Assistant geladen. Warte ein wenig oder lade die Seite neu. Den Rest einer Regel, die es schon gibt, kannst du trotzdem ändern und speichern.",
        startMissing: "Wähle mindestens eine Sache, die die Regel startet.",
        startsOff:
          "Alles, was diese Regel startet, ist ausgeschaltet. Schalte etwas davon wieder ein oder füge etwas anderes hinzu.",
        tooManyStarts: (most: number): string =>
          `Eine Regel kann höchstens ${most} Auslöser haben. Entferne einige davon.`,
        startTooLong:
          "Was diese Regel startet, ist zu lang zum Speichern (mehr als 16 KB). Kürze es.",
        startRefused: (words: string): string =>
          "Es wurde nichts gespeichert, weil Home Assistant das nicht akzeptiert. Prüfe, ob alles " +
          `ausgefüllt ist. Die Meldung lautet: „${words}“`,
        startReplaced:
          "Was diese Regel startet, wurde anderswo geändert. Wenn du speicherst, ersetzt deine Eingabe diese Änderung. Wenn du ohne Speichern gehst, bleibt sie.",
        startUnread:
          "Home Assistant kann das YAML nicht lesen, das du hier geschrieben hast. Deshalb kann die Regel nicht gespeichert werden. Korrigiere es zuerst.",
        back: (display: string): string => `Zurück zu ${display}`,
        shows: "Was sie zeigt",
        usual: "Das übliche Dashboard",
        moves: {
          next: "Das nächste Dashboard der Liste",
          previous: "Das vorherige Dashboard der Liste",
        },
        movesHelp: "Wenn diese Regel startet, enden alle laufenden Regeln.",
        name: "Name",
        nameMissing: "Gib einen Namen für die Regel ein.",
        howLong: "Wie lange",
        ends: {
          stays: "Bis etwas anderes das ändert",
          for: "Einige Minuten lang",
          until: "Bis zu einer Uhrzeit",
        },
        minutes: "Minuten",
        minutesWrong: (first: number, last: number): string =>
          `Gib ganze Minuten ein, von ${first} bis ${last} (7 Tage).`,
        time: "Uhrzeit",
        timeMissing: "Gib eine Uhrzeit ein.",
        countsFromStart:
          "Die Minuten zählen ab dem Start der Regel, auch wenn das Bild das Display erst später erreicht.",
        runsNow:
          "Diese Regel läuft gerade. Wenn du speicherst, läuft sie mit dem neuen Ende weiter, gezählt ab ihrem Start. Ist das schon vorbei, endet die Regel sofort.",
        startsNow:
          "Wenn ihre Startzeit vorbei ist und ihr Ende noch kommt, startet die Regel, sobald du speicherst, außer sie läuft schon.",
        mayRun:
          "Falls diese Regel hinter der gezeigten läuft, zählt auch ihr neues Ende ab ihrem Start.",
        atOnce: "Sofort zeigen",
        atOnceHelp:
          "Die Regel wartet dann nicht auf den kürzesten Abstand zwischen zwei Aktualisierungen. Auch eine Taste des Displays wartet darauf nie. Nur eine Pause hält beides auf.",
        hasEndNow:
          "Diese Regel hat jetzt ein Ende und wird deshalb ohnehin sofort gezeigt.",
        onBattery:
          "Eine Regel, die oft startet und ihr Dashboard sofort zeigt, leert die Batterie schneller.",
        maybeOnBattery:
          "Home Assistant weiß nicht, woher dieses Display seinen Strom bekommt. Eine Regel, die oft startet und ihr Dashboard sofort zeigt, leert eine Batterie schneller.",
        changed:
          "Diese Regel wurde inzwischen geändert. Wenn du speicherst, gilt, was du hier gewählt hast.",
        changedMeanwhile:
          "Diese Regel wurde inzwischen geändert. Deshalb wurde noch nichts gespeichert. Was du hier gewählt hast, ist noch da. Sieh dir die Regel an und speichere noch einmal: Dann gilt es.",
        storedNow: (value: string): string => `Gespeichert ist jetzt: ${value}`,
        endLost:
          "Diese Regel wurde inzwischen geändert und kann jetzt kein Ende haben. Das Ende, das du gewählt hast, wird nicht gespeichert.",
        deleted:
          "Diese Regel wurde inzwischen gelöscht. Was du hier gewählt hast, ist noch da, und du kannst es als neue Regel speichern.",
        saveAsNew: "Als neue Regel speichern",
        noAnswer:
          "Es kam keine Antwort. Deshalb weiß Studio nicht, ob das gespeichert wurde. Wenn ja, schließt sich diese Seite, sobald Home Assistant wieder da ist. Bleibt sie offen, speichere noch einmal.",
      },
    },
    copy: {
      open: "Auf ein anderes Display kopieren",
      choose: (source: string): string =>
        `Welches Display bekommt den Zeitplan von ${source}? Dazu gehören das übliche Dashboard ` +
        "oder die Liste, die Abstände der Aktualisierungen, die Ruhezeit und die Regeln.",
      otherSize:
        "Es hat eine andere Größe. Deshalb passen diese Dashboards nicht.",
      to: (target: string): string => `Auf ${target} kopieren`,
      loading: "Studio sieht nach, was sich ändert…",
      now: "Jetzt",
      after: "Nach dem Kopieren",
      on: "An",
      off: "Aus",
      none: "Keine",
      notInUse: "gerade nicht verwendet",
      differs: "in Einzelheiten anders",
      otherOrder: "in anderer Reihenfolge",
      inList: (dashboard: string, place: number): string =>
        `${dashboard}, Nummer ${place} in der Liste`,
      sizes: (picture: string, display: string): string =>
        `${picture} statt ${display}`,
      refused: (target: string): string =>
        `Auf ${target} lässt sich noch nichts kopieren:`,
      ready: (target: string): string =>
        `Du kannst jetzt kopieren. Das würde sich auf ${target} ändern:`,
      notes: {
        target_damaged:
          "Die jetzigen Einstellungen des Displays sind unbrauchbar.",
        turns_left_out: "Beschädigte Einträge der Liste fallen weg",
        rule_left_out:
          "Studio kann diese Regel nicht verwenden. Deshalb fällt sie weg.",
        longest_raised: (from: string, to: string): string =>
          `In der Kopie wird der längste Abstand ${to} statt ${from}, ` +
          "weil er nicht unter dem kürzesten liegen kann.",
        button_replaced: (from: string, to: string): string =>
          `${to} startet sie, nicht ${from}.`,
        source_named: (source: string): string =>
          `Was sie startet, gehört noch zu ${source}. Prüfe das nach dem Kopieren.`,
      },
      changed:
        "Inzwischen wurde etwas geändert. Es wurde nichts kopiert. Sieh dir das deshalb noch einmal an.",
      unsure: "Studio weiß nicht, ob der Zeitplan kopiert wurde.",
      same: (target: string): string =>
        `Das Kopieren würde auf ${target} nichts ändern.`,
      confirm: (target: string): string => `Zeitplan von ${target} ersetzen`,
      done: (source: string, target: string): string =>
        `${target} hat jetzt den Zeitplan von ${source}. Beide lassen sich einzeln ändern.`,
    },
    sentPicture: {
      show: "Bild ansehen",
      of: (time: string, display: string): string =>
        `Bild von ${time} für ${display}`,
      picture: "Das Bild, wie es gesendet wurde",
      loading: "Das Bild wird geladen…",
      loadFailed: "Das Bild konnte nicht geladen werden.",
      tryAgain: "Erneut versuchen",
      resend: "Noch einmal senden",
      exact: (display: string, time: string): string =>
        `${display} bekommt genau dieses Bild, mit den Daten von ${time}.`,
      returns: (name: string): string =>
        `„${name}“ kommt mit der nächsten Aktualisierung zurück.`,
      unreachable:
        "Home Assistant muss das Display erst erreichen, bevor du etwas senden kannst.",
      gone: "Das Bild ist nicht mehr da.",
      noRoom: "Das Bild ist nicht mehr da. Studio behält nur die neuesten.",
      restarted:
        "Das Bild ist nicht mehr da. Studio behält Bilder nur, bis Home Assistant neu startet.",
      /** Below the last sends, once for all of them. */
      older: {
        noRoom:
          "Ältere Bilder sind nicht mehr da. Studio behält nur die neuesten.",
        restarted:
          "Ältere Bilder sind nicht mehr da. Studio behält Bilder nur, bis Home Assistant neu startet.",
        noRoomOrRestarted:
          "Ältere Bilder sind nicht mehr da. Studio behält nur die neuesten, und nur, bis Home Assistant neu startet.",
      },
      changed:
        "Das wurde inzwischen erneut versucht, und es gibt ein neueres Bild. Sieh es dir an, bevor du es sendest.",
      notSent:
        "Es wurde nichts gesendet. Das wurde inzwischen erneut versucht, und es gibt ein neueres Bild.",
      about: (picture: string, text: string): string => `${picture}: ${text}`,
      showNewer: "Neueres Bild ansehen",
      noAnswer:
        "Es kam keine Antwort. Deshalb weiß Studio nicht, ob das Bild gesendet wurde. Sobald Home Assistant wieder da ist, steht es unter „Zuletzt gesendet“.",
      failed: "Das Bild konnte nicht gesendet werden.",
    },
    sends: {
      title: "Zuletzt gesendet",
      loading: "Die letzten Sendungen werden geladen…",
      none: "Studio hat noch nichts an dieses Display gesendet",
      loadFailed:
        "Home Assistant sagt Studio gerade nicht, was zuletzt gesendet wurde. Studio fragt von selbst erneut.",
      showAll: (count: number): string => `Alle ${count} anzeigen`,
      showFewer: "Weniger anzeigen",
      card: "Die Karte mit den Zahlen",
      because: (text: string, why: string): string => `${text}, weil ${why}`,
      sending: "Wird gesendet",
      updated: "Aktualisiert",
      sent: "Gesendet",
      asleep: "Das Display schläft und bekommt das Bild, sobald es aufwacht",
      unconfirmed: "OpenDisplay meldet nicht, ob es angekommen ist",
      notSent: (why: string): string => `Nicht gesendet: ${why}`,
      samePicture: "Das Bild ist dasselbe",
      alreadyWaiting: "Dasselbe Bild wartete schon auf das Display",
      paused: "Das Display ist pausiert",
      dropped: (why: string): string => `Nicht beim Display angekommen: ${why}`,
      failed: (why: string): string => `Fehlgeschlagen: ${why}`,
      stopped: "Vor dem Senden abgebrochen",
      stoppedBy: (why: string): string => `Vor dem Senden abgebrochen: ${why}`,
      unknownResult: "Studio weiß nicht, was daraus geworden ist",
      unknownReason: "Studio weiß nicht, warum",
      saidWords: (words: string): string => `OpenDisplay meldet „${words}“`,
      tried: "Versucht",
      waited: (since: string): string => `Wartete seit ${since}`,
      often: (count: number, since: string): string =>
        `${count}-mal seit ${since}`,
      lastBecause: (often: string, why: string): string =>
        `${often}, zuletzt, weil ${why}`,
      entityChanged: (name: string): string => `sich ${name} geändert hat`,
      anEntityChanged: "sich eine Entität geändert hat",
      ruleStarted: (name: string): string => `die Regel „${name}“ begonnen hat`,
      ruleEnded: (name: string): string => `die Regel „${name}“ zu Ende war`,
      ruleWentOn: (name: string): string =>
        `die Regel „${name}“ zum nächsten Dashboard gewechselt hat`,
      ruleWentBack: (name: string): string =>
        `die Regel „${name}“ zum vorherigen Dashboard gewechselt hat`,
      resent: (time: string): string =>
        time
          ? `jemand das Bild von ${time} erneut gesendet hat`
          : "jemand ein früheres Bild erneut gesendet hat",
      causes: {
        person: "jemand das wollte",
        orientation_card: "jemand wissen wollte, wo beim Display oben ist",
        calibration_picture: "jemand ein Testbild sehen wollte",
        automation: "eine Automation das wollte",
        content_time: "etwas darin von der Zeit abhängt",
        longest_interval: "der längste Abstand um war",
        saved: "das Dashboard gespeichert wurde",
        reloaded: "die Widgets neu geladen wurden",
        battery_mark:
          "das Zeichen für eine schwache Batterie ein- oder ausgeschaltet wurde",
        start:
          "Studio gerade gestartet war oder das Display gerade gefunden hatte",
        chosen: `dieses Dashboard gewählt oder „${keepUpToDate}“ eingeschaltet wurde`,
        returned: "das Display vorher ein anderes Bild gezeigt hat",
        turn: "es in der Liste des Displays an der Reihe war",
        next: "eine Regel zum nächsten Dashboard gewechselt hat",
        previous: "eine Regel zum vorherigen Dashboard gewechselt hat",
        retry: "der letzte Versuch fehlgeschlagen ist",
        margins: "die Ränder des Displays geändert wurden",
        rule: "eine Regel begonnen hat",
        rule_ended: "zu Ende war, was es vorübergehend gezeigt hat",
        message: "eine Automation eine Nachricht gezeigt hat",
      },
      failures: {
        dashboard_broken: "Das Dashboard ist defekt",
        dashboard_draft: "Das Dashboard ist ein Entwurf",
        dashboard_unknown: "Das Dashboard wurde gelöscht",
        display_changed:
          "Das Display braucht jetzt ein Bild in einer anderen Größe",
        display_failed: "OpenDisplay konnte das Bild nicht senden",
        display_size: "Das Dashboard hat eine andere Größe als das Display",
        display_unavailable:
          "Home Assistant konnte das Display nicht erreichen",
        home_assistant_stopped: "Home Assistant wurde beendet",
        not_loaded: "Studio war ausgeschaltet",
        picture_not_read: "OpenDisplay konnte das Bild nicht lesen",
        render_failed: "Studio konnte das Bild nicht zeichnen",
        upload_failed:
          "Das Bild konnte nicht gesendet werden. Warum, steht im Protokoll von Home Assistant",
        upload_stopped:
          "OpenDisplay wurde währenddessen ausgeschaltet oder neu geladen",
      },
    },
    health: {
      title: "Zustand",
      needAttention: (count: number): string =>
        count === 1
          ? "1 braucht Aufmerksamkeit"
          : `${count} brauchen Aufmerksamkeit`,
      failed: "Die letzte Aktualisierung ist fehlgeschlagen",
      lastSent: (time: string): string =>
        `Zuletzt gesendet: ${time} (nicht bestätigt)`,
      noPicture: "Davon gibt es kein Bild.",
      changedByOthers: (time: string): string =>
        `Etwas anderes hat seitdem an dieses Display gesendet (${time}). ` +
        "Vielleicht zeigt es jetzt ein anderes Bild.",
      neverReached: (names: string): string =>
        `Eingerichtet, aber nie erreicht: ${names}`,
      unknown: "Unbekannt",
      bluetooth: "Bluetooth",
      reachable: "Erreichbar",
      unreachable: "Über Bluetooth nicht erreichbar",
      signal: "Signal",
      lastContact: "Zuletzt über Bluetooth gehört",
      firmware: "Firmware",
      colors: "Farben",
      has: "Ausstattung",
      noParts: "Keine Tasten oder anderen Extras",
      unknownParts: (names: string): string => `Unbekannt: ${names}`,
      parts: {
        buttons: (count: number | null): string => {
          if (count === null) return "Tasten";
          return `${count} ${count === 1 ? "Taste" : "Tasten"}`;
        },
        touch: "Touch",
        light: "Licht",
        buzzer: "Summer",
        nfc: "NFC",
        wifi: "WLAN",
        climate: "Sensor für Temperatur oder Feuchte",
      },
    },
    changeFailed:
      "Die Einstellungen des Displays konnten nicht geändert werden",
    noAnswer:
      "Es kam keine Antwort. Deshalb weiß Studio nicht, ob das gespeichert wurde. Sobald Home Assistant wieder da ist, steht in den Einstellungen unter Displays, was gespeichert ist.",
    noAnswerHere:
      "Es kam keine Antwort. Deshalb weiß Studio nicht, ob das gespeichert wurde. Was gespeichert ist, steht hier, sobald Home Assistant wieder da ist.",
    about: (display: string, text: string): string =>
      `Einstellungen von ${display}: ${text}`,
    offer: {
      replaces: (display: string, name: string): string =>
        `Das übliche Dashboard von ${display} ist „${name}“. ` +
        "Der Knopf setzt dieses hier an seine Stelle.",
      keep: (display: string): string =>
        `${display} mit diesem Dashboard aktuell halten`,
      replacesList: (display: string, count: number): string =>
        `${display} verwendet eine ${listOf(count)}. ` +
        "Der Knopf setzt dieses Dashboard an ihre Stelle. Die Liste bleibt erhalten.",
      keepInTurn: (display: string): string => `${display} aktuell halten`,
      keepSeveral: "Diese Displays mit diesem Dashboard aktuell halten",
      ask: "Studio kann dieses Dashboard erneut senden, sobald sich darin etwas ändert.",
      returns: (display: string, name: string): string =>
        `${display} wird mit „${name}“ aktuell gehalten. ` +
        "Das kommt bei der nächsten Aktualisierung zurück.",
      kept: (display: string): string =>
        `Studio hält ${display} jetzt mit diesem Dashboard aktuell. ` +
        "Ändern kannst du das in den Einstellungen unter Displays.",
    },
    guide: {
      willKeep: (display: string): string =>
        `Wenn du es sendest, hält Studio ${display} damit auch aktuell: ` +
        "Es sendet das Dashboard erneut, wenn sich darin etwas ändert.",
      replaces: (display: string, name: string): string =>
        `Das übliche Dashboard von ${display} ist „${name}“. Dieses hier tritt an seine Stelle.`,
      replacesList: (display: string, count: number): string =>
        `${display} verwendet eine ${listOf(count)}. ` +
        "Dieses Dashboard tritt an ihre Stelle. Die Liste bleibt erhalten.",
      mayReplace: (display: string): string =>
        `Wenn ${display} ein anderes übliches Dashboard oder eine Liste von Dashboards hat, ` +
        "tritt dieses hier an deren Stelle. Eine Liste bleibt erhalten.",
      kept: (display: string): string =>
        `Studio hält ${display} mit diesem Dashboard aktuell. ` +
        "Ändern kannst du das in den Einstellungen unter Displays.",
      notKept: (display: string, reason: string): string =>
        `Studio hält ${display} noch nicht mit diesem Dashboard aktuell. ${reason}`,
    },
  },

  proposals: {
    listTitle: "Vorschläge von KI-Assistenten",
    review: "Prüfen",
    hint: "Ein KI-Assistent schlägt Änderungen an diesem Dashboard vor.",
    somethingChanged:
      "Etwas hat sich geändert. Prüfe den Vorschlag noch einmal.",
    gone: "Dieser Vorschlag wartet nicht mehr.",
    loadFailed: "Der Vorschlag konnte nicht geladen werden",
    discardFailed: "Der Vorschlag konnte nicht verworfen werden",
    title: "Vorschlag eines KI-Assistenten",
    changesTo: (name: string): string => `Änderungen an „${name}“`,
    newOne: (name: string): string => `Neues Dashboard „${name}“`,
    note: "Der Assistent schreibt:",
    loading: "Vorschlag wird geladen…",
    current: "Jetzt",
    asRead: "Als der Assistent es gelesen hat",
    proposed: "Vorschlag",
    withoutWeb:
      "Im vorgeschlagenen Bild fehlen Bilder aus dem Internet, bis du sie erlaubst.",
    listLabel: "Änderungen",
    nothingNew: "Dein Dashboard hat das alles schon.",
    doesNotFit:
      "Das passt nicht mehr zu deinem Dashboard. Du kannst es als eigenen Entwurf öffnen.",
    notSaved:
      "Übernehmen speichert nicht. Anzeigen behalten ihr Bild, bis du speicherst.",
    draftIsSaved:
      "Ein Entwurf wird sofort gespeichert. Er ist noch auf keiner Anzeige.",
    discard: "Verwerfen",
    separate: "Als eigenen Entwurf öffnen",
    draft: "Als Entwurf öffnen",
    quoted: (text: string): string => `„${text}“`,
    of: (element: string, setting: string): string => `${element}, ${setting}`,
    now: (setting: string, after: string, before: string): string =>
      `${setting}: ${after} (vorher: ${before})`,
    changed: (setting: string): string => `${setting}: geändert`,
    template: (setting: string): string => `${setting} (Vorlage)`,
    added: (element: string): string => `Hinzugefügt: ${element}`,
    removed: (element: string): string => `Entfernt: ${element}`,
    reordered: "neuer Platz in der Reihenfolge",
    isIn: "Container",
    otherContainer: (name: string): string =>
      `in einen anderen Container namens ${name} verschoben`,
    noContainer: "keiner",
    yes: "ja",
    no: "nein",
    notSet: "nicht gesetzt",
    settings: {
      name: "Name",
      locked: "Gesperrt",
      hidden: "Ausgeblendet",
      region: "Bereich",
    },
    more: (count: number): string => `und ${count} weitere`,
    failed: {
      title: "Ein Teil ist nicht mehr möglich",
      help: "Dein Dashboard hat sich geändert, seit der Assistent es gelesen hat. Änderungen an diesen Elementen fallen weg:",
    },
  },

  assistantSave: {
    title: "Änderungen des KI-Assistenten speichern?",
    shown:
      "Dieses Dashboard ist „Bereit“. Die Media Source ändert sich, und ebenso diese Displays, wenn sie das Dashboard das nächste Mal zeigen:",
    notShown:
      "Dieses Dashboard ist „Bereit“. Die Media Source ändert sich. Kein Display zeigt das Dashboard von selbst.",
    unknown:
      "Dieses Dashboard ist „Bereit“. Die Media Source ändert sich. Studio konnte nicht feststellen, welche Displays das Dashboard von selbst zeigen.",
    usual: "übliches Dashboard",
    inList: "in der Liste",
    rule: (name: string): string => `Regel „${name}“`,
  },

  versions: {
    title: "Frühere Versionen",
    assistantChanges: "Mit Änderungen eines KI-Assistenten.",
    hint: "Studio behält die letzten 10 gespeicherten Versionen. Wenn du zurückkehrst, wird das als neue Version gespeichert, es geht also nichts verloren. Die Bilder zeigen die Daten von jetzt, nicht die von damals.",
    current: (time: string): string =>
      `Die aktuelle Version wurde am ${time} gespeichert.`,
    list: "Frühere Versionen, neueste zuerst",
    empty:
      "Es gibt noch keine früheren Versionen. Studio behält jedes Mal eine, wenn du eine Änderung speicherst.",
    loading: "Versionen werden geladen…",
    loadFailed: "Die früheren Versionen konnten nicht geladen werden",
    unreadable:
      "Die früheren Versionen lassen sich nicht lesen. Das Dashboard selbst ist nicht betroffen.",
    drawing: "Wird gezeichnet…",
    picture: (time: string): string => `Bild der Version vom ${time}`,
    noPicture: "Kein Bild",
    noTime: "Zeit unbekannt",
    broken: "Lässt sich nicht mehr verwenden:",
    restore: "Zu dieser Version zurückkehren",
    restoreLabel: (time: string): string =>
      `Zu dieser Version zurückkehren, gespeichert am ${time}`,
    restored: (time: string): string =>
      `Das Dashboard ist jetzt wieder so, wie es am ${time} gespeichert wurde. ` +
      "Die Version davor steht oben in der Liste.",
    sameAlready: (time: string): string =>
      `Das Dashboard war schon so, wie es am ${time} gespeichert wurde. Es wurde nichts geändert.`,
    restoreFailed: "Die Rückkehr zu dieser Version ist fehlgeschlagen",
    notKept:
      "Die Version, die ersetzt würde, konnte nicht als frühere Version aufbewahrt werden. Es wurde deshalb nichts geändert. Vielleicht ist der Speicher von Home Assistant voll. Mehr steht im Protokoll.",
    lost: (names: string[]): string =>
      "Gespeichert, aber die Version davor konnte nicht aufbewahrt werden: " +
      `${names.map((name) => `„${name}“`).join(", ")}. ` +
      "Es gibt keinen Weg zurück zum vorherigen Stand. Vielleicht ist der Speicher von Home Assistant voll. Mehr steht im Protokoll.",
    changedMeanwhile:
      "Das Dashboard wurde inzwischen an anderer Stelle gespeichert, daher wurde nichts geändert. Du siehst jetzt die neueste Liste. Bitte wähle noch einmal.",
    discardChanges:
      "Dieses Dashboard ist mit Änderungen geöffnet, die du nicht gespeichert hast. Sie gehen verloren, wenn du zu einer früheren Version zurückkehrst. Trotzdem zurückkehren?",
    close: "Schließen",
  },

  gallery: {
    title: "Dashboards",
    count: (count: number): string =>
      `${count} ${count === 1 ? "Dashboard" : "Dashboards"}`,
    newDashboard: "Neues Dashboard",
    importDashboard: "Importieren",
    importTitle: "Ein neues Dashboard aus einer Dashboard-Datei erstellen",
    settings: "Einstellungen",
    addDashboard: "Dashboard hinzufügen",
    filters: "Dashboard-Filter",
    search: "Dashboards durchsuchen",
    searchPlaceholder: "Dashboards durchsuchen…",
    sort: "Sortieren",
    sortDashboards: "Dashboards sortieren",
    sortUpdated: "Zuletzt geändert",
    sortName: "Name A–Z",
    savedDashboards: "Gespeicherte Dashboards",
    noResults: "Keine Dashboards gefunden",
    noResultsHint: "Versuche eine andere Suche.",
    updated: (date: string): string => `Geändert ${date}`,
    open: (name: string): string => `Dashboard ${name} öffnen`,
    actionsFor: (name: string): string => `Aktionen für Dashboard ${name}`,
    menuFor: (name: string): string => `Aktionen für ${name}`,
    renameField: (name: string): string => `Dashboard ${name} umbenennen`,
    menu: {
      rename: "Umbenennen",
      duplicate: "Duplizieren",
      copyAsAdvanced: "Als „Erweitert“ kopieren",
      versions: "Frühere Versionen",
      delete: "Löschen",
    },
    broken: {
      status: "Defekt",
      count: (count: number): string => `${count} defekt`,
      unnamed: "Dashboard ohne Namen",
      open: (name: string): string => `Was mit ${name} nicht stimmt`,
      hint: "Lässt sich nicht öffnen. Wähle es aus, um zu sehen, was du tun kannst.",
      title: "Dieses Dashboard lässt sich nicht öffnen",
      kept: "Es passt nicht mehr zu deinen Widgets oder zu dieser Version von OpenDisplay Studio. Nichts ist verloren: Es ist genau so gespeichert, wie du es gesichert hast, kann aber nicht angezeigt, bearbeitet oder gesendet werden.",
      reason: "Das passt nicht:",
      recover:
        "Wenn du ein Widget aktualisiert oder ersetzt hast, stelle die frühere Version wieder her. Öffne dann in den Einstellungen den Bereich Widgets und wähle „Widgets neu laden“. Das Dashboard kommt von selbst zurück.",
      versions:
        "Oder kehre zu einer früheren Version zurück, die noch funktioniert:",
      copy: "Du kannst auch eine genaue Kopie als Sicherung oder für eine Hilfeanfrage speichern oder das Dashboard löschen. Der Import kann diese Kopie nicht lesen.",
      export: "Genaue Kopie exportieren",
    },
    deleteTitle: "Dashboard löschen?",
    deleteBody: "und alle seine Elemente werden endgültig entfernt.",
    deleteWarning:
      "Auch die früheren Versionen werden gelöscht. Diese Aktion kann nicht rückgängig gemacht werden.",
    deleteAction: "Dashboard löschen",
    deleting: "Wird gelöscht…",
  },

  newDashboard: {
    title: "Neues Dashboard",
    subtitle: "Eine eigene OpenDisplay-Fläche erstellen",
    startFrom: "Beginnen mit",
    sources: "Dashboard-Quelle",
    fromDevice: "Von Gerät",
    fromDeviceHint: "Größe und Farben",
    preset: "Vordefiniertes Display",
    presetHint: "Ein bekanntes Display wählen",
    customSize: "Eigene Größe",
    customSizeHint: "Größe und Farben festlegen",
    device: "Gerät",
    display: "Display",
    loadingDevices: "OpenDisplay-Geräte werden gesucht…",
    noDevices:
      "Keine OpenDisplay-Geräte gefunden. Richte die OpenDisplay-Integration ein oder beginne mit einem vordefinierten Display.",
    deviceDetails: "Größe und Farben des Dashboards",
    colors: "Farben",
    create: "Dashboard erstellen",
    previewLabel: "Vorschau des Displays",
    turnLeft: "Um 90° nach links drehen",
    creating: "Wird erstellt…",
  },

  starters: {
    title: "Inhalt",
    empty: "Leeres Dashboard",
    emptyHint: "Füge alles selbst hinzu.",
    loading: "Passende Dashboards werden gesucht…",
    nothingFits: "Für dieses Display gibt es kein fertiges Dashboard.",
    failed:
      "Die fertigen Dashboards konnten nicht geladen werden. Du kannst mit einem leeren beginnen.",
    gone: (name: string): string => `„${name}“ passt nicht auf dieses Display.`,
    nameHint: (name: string): string =>
      `Ohne eigenen Namen heißt es „${name}“.`,
    chooseSources: "Wähle deine Quellen",
    sourceDoesNotFit:
      "Eine gewählte Entität passt nicht zu allem, was sie verwendet. Wähle eine andere.",
    sourceNotHere:
      "Eine gewählte Entität gibt es nicht mehr in Home Assistant. Wähle eine andere.",
  },

  guide: {
    emptyTitle: "Noch keine Dashboards",
    emptyHint: "Wähle dein Display, wähle, was es zeigt, und sende es.",
    start: "Dein Display einrichten",
    guideMe: "Schritt für Schritt",
    step: (step: number, count: number): string =>
      `Schritt ${step} von ${count}`,
    pickDisplay: "Wähle dein Display",
    pickContent: "Wähle, was es zeigt",
    send: "Sende es",
    keep: "Speichere es",
    saved: "Dein Dashboard ist gespeichert",
    notSent: "Gespeichert, aber nicht gesendet",
    maybeSent: "Gespeichert und vielleicht gesendet",
    maybeSentHint:
      "Das Dashboard ist gespeichert, aber nach dem Senden kam keine Antwort. Das Bild ist vielleicht schon unterwegs. Sieh auf dem Display nach, bevor du es erneut sendest.",
    maybeStored: (name: string): string =>
      `Beim Speichern von „${name}“ kam keine Antwort, und es wurde nichts gesendet. ` +
      "Sieh in der Liste der Dashboards nach. Wenn es dort ist, öffne es und mach dort weiter. Wenn nicht, beginne neu.",
    maybeStoredListOld: (name: string): string =>
      `Beim Speichern von „${name}“ kam keine Antwort, und es wurde nichts gesendet. ` +
      "Auch die Liste der Dashboards konnte nicht geladen werden. Lade die Seite neu und sieh dort nach, bevor du neu beginnst.",
    notStored: (name: string): string =>
      `„${name}“ wurde nicht gespeichert. Öffne die Anleitung, um es erneut zu versuchen.`,
    reason: (reason: string): string => `Der Grund: ${reason}`,
    noDisplay:
      "Studio hat kein Display gefunden. Füge deins in Home Assistant hinzu. Displays in der Nähe erscheinen dort von selbst. Suche danach erneut.",
    unavailable: (names: string): string =>
      `Home Assistant erreicht gerade nicht: ${names}. ` +
      "Wenn das Display schläft, wecke es und suche erneut. " +
      "Hilft das nicht, sieh nach, was Home Assistant dazu meldet.",
    openIntegrations: "Integrationen öffnen",
    lookAgain: "Erneut suchen",
    looking: "Wird gesucht…",
    nothingNew: "Kein neues Display gefunden.",
    found: (names: string): string => `Gefunden: ${names}`,
    sizeHint:
      "Du kannst auch ohne Display weitermachen. Wähle eine Größe und später dein Display.",
    contentFor: (display: string): string => `Für ${display}`,
    contentHint:
      "Die Bilder zeigen Beispieldaten. Deine eigenen wählst du gleich.",
    goesTo: (device: string): string =>
      `Geht an ${device}. Es ersetzt, was jetzt auf dem Display ist.`,
    noDestination:
      "Es wird dann als Entwurf gespeichert. Sobald du ein Display hast, öffne das Dashboard, wähle das Display in den Dashboard-Einstellungen und drücke „An Gerät senden“.",
    withoutSource: (names: string): string =>
      `Ohne Quelle, daher bitten sie auf dem Display darum: ${names}`,
    drawing: "Dein Dashboard wird mit deinen Daten gezeichnet…",
    storing: "Wird gespeichert…",
    sending: (device: string): string =>
      `Wird an ${device} gesendet. Das kann einige Minuten dauern.`,
    resultOf: (name: string, result: string): string => `„${name}“: ${result}`,
    savedNotSent: (name: string, reason: string): string =>
      `„${name}“ ist gespeichert, wurde aber nicht gesendet: ${reason}`,
    actions: {
      withoutDisplay: "Ohne Display weiter",
      empty: "Mit leerem Dashboard beginnen",
      chooseSources: "Quellen wählen",
      keep: "Als Entwurf behalten",
      send: (device: string): string => `An ${device} senden`,
      tryAgain: "Erneut versuchen",
      open: "Im Editor öffnen",
      done: "Fertig",
    },
  },
  dashboardSettings: {
    title: "Dashboard-Einstellungen",
    subtitle:
      "Übernehmen ändert das Dashboard in einem Schritt, den du rückgängig machen kannst. Speichern sichert es.",
    display: "Display",
    paddingTooLarge: (largest: number): string =>
      `Der äußere Abstand lässt auf diesem Display keinen Platz. Wähle höchstens ${largest} Pixel.`,
  },

  colorSettings: {
    title: "Farben",
    nativeColors: "Nur Farben des Displays verwenden",
    withNative:
      "Text, Symbole und Linien bleiben ohne Punkte. Eine Farbe, die das Display nicht hat, wird zu einer ähnlichen, zu Grau oder zu Schwarz. Fotos und helle Flächen entstehen aus Punkten.",
    withAny:
      "Du kannst jede Farbe wählen. Alles, was das Display nicht hat, entsteht aus Punkten, auch Text und Linien. Das kann schlechter lesbar sein.",
    fullColor: {
      noLibrary:
        "Dafür brauchst du OpenDisplay aus HACS, ab Version 4.1. Bis dahin sendet Studio alle Farben, und OpenDisplay setzt die Punkte. Wenn du es gerade aktualisiert hast, starte Home Assistant neu.",
      otherSize:
        "Dieses Dashboard hat eine andere Größe als sein Display. OpenDisplay ändert die Größe und setzt die Punkte. Das Display kann also anders aussehen als die Vorschau.",
      ofDisplay: {
        display_mode:
          "In OpenDisplay hat dieses Display einen eigenen „Anzeigemodus“. Dort macht OpenDisplay die Farben. Das Display kann also anders aussehen als die Vorschau.",
        unknown_colors:
          "Studio kennt die Farben dieses Displays nicht. OpenDisplay macht sie. Das Display kann also anders aussehen als die Vorschau.",
      },
    },
    ditherMode: "Wie Punkte gesetzt werden",
    ditherModeHelp:
      "„Keine“ nimmt die nächstliegende Farbe, auch in Fotos. " +
      "Nur wo Dithering aus ist, behalten Füllfarben ihr Punktmuster.",
    ditherModes: { none: "Keine", ordered: "Geordnet" },
  },

  dithering: {
    choices: { inherit: "Wie das, worin es liegt", on: "An", off: "Aus" },
    help: {
      on: "Gut für Fotos. Text und Linien sind vielleicht schlechter zu lesen, außer in einer Farbe des Displays.",
      off: "Text, Symbole und Linien bleiben ohne Punkte. Helle Flächen können trotzdem aus Punkten entstehen.",
      photoOff:
        "Jeder Punkt bekommt die nächstliegende Farbe des Displays. Helle Teile können verschwinden.",
    },
    now: {
      on: "Jetzt an: Farben, die das Display nicht hat, entstehen aus Punkten.",
      off: "Jetzt aus: Text, Symbole und Linien bleiben ohne Punkte.",
      photoOff:
        "Jetzt aus: Jeder Punkt bekommt die nächstliegende Farbe des Displays. Helle Teile können verschwinden.",
    },
  },

  sending: {
    title: "Senden",
    help: "Gilt, wenn Studio das Dashboard sendet. Eine Automation, die die Media Source hochlädt, hat eigene Einstellungen.",
    byDefault: "Standard von OpenDisplay",
    notOffered: (name: string): string =>
      `${name} (von deinem OpenDisplay nicht angeboten)`,
    refreshMode: "Aktualisierungsmodus",
    refreshModeHelp:
      "„Vollständig“ entfernt alle Reste des alten Bildes. „Schnell“ und „Teilweise“ flackern weniger, können aber Reste hinterlassen, und nicht jedes Display unterstützt sie.",
    refreshModes: {
      full: "Vollständig",
      fast: "Schnell",
      partial: "Teilweise",
    },
  },

  displayReview: {
    title: "Auf dem neuen Display",
    subtitle:
      "Noch ist nichts geändert. Sieh dir das an und wähle dann Übernehmen oder Zurück.",
    colors: {
      title: "Diese Farben hat das Display nicht",
      help: "Behalte oder ersetze jede Farbe. Eine behaltene bleibt gespeichert, kann auf dem Display aber anders aussehen oder schlecht zu sehen sein. Farben in Vorlagen bleiben.",
    },
    outside: {
      title: "Diese Elemente sind abgeschnitten oder nicht mehr zu sehen",
      help: "Studio skaliert und verschiebt sie nicht. Das kannst du nach dem Übernehmen tun.",
      helpWithMoved:
        "Studio ändert nur die Elemente der nächsten Liste. Den Rest kannst du danach anpassen.",
    },
    cannotTell: {
      title:
        "Studio weiß nicht, welche Elemente abgeschnitten oder nicht mehr zu sehen sind",
      help: "Die Vorschau konnte nicht gezeichnet werden. Prüfe nach dem Übernehmen die Ränder.",
    },
    moved: {
      title: "Diese Elemente können Position oder Größe nicht behalten",
      help: "Sie liegen zu weit außerhalb oder sind zu groß und werden näher gerückt oder kleiner.",
    },
    back: "Zurück",
  },

  displayPicker: {
    missingDevice: "Das jetzige Display, nicht verfügbar",
    otherSize: (device: string): string =>
      `${device} hat jetzt eine andere Größe, daher passt dieses Dashboard nicht mehr darauf.`,
    useSize: (width: number, height: number): string =>
      `${width} × ${height} verwenden`,
    misfit: "Dieses Dashboard passt nicht mehr auf sein Display",
    change: "Display ändern",
  },

  displayTrial: {
    title: "Auf einem anderen Display testen",
    hint: "Nur eine Vorschau. Dein Dashboard ändert sich nicht.",
    keep: "Um ein Display zu behalten, wähle es in den Dashboard-Einstellungen.",
    drawing: "Wird gezeichnet…",
    wrongSize: "Gib eine Breite und eine Höhe von 64 bis 4096 Pixeln ein.",
    colors: {
      title: "Diesem Display fehlen Farben",
      help: "Sie können dort anders aussehen.",
    },
    outside: {
      title:
        "Diese Elemente sind auf diesem Display abgeschnitten oder nicht zu sehen",
      help: "Studio skaliert und verschiebt sie nicht.",
      helpWithMoved: "Studio ändert nur die Elemente der nächsten Liste.",
    },
    cannotTell: {
      title:
        "Studio weiß nicht, welche Elemente abgeschnitten oder nicht zu sehen sind",
      help: "Sieh dir die Ränder des Bildes an.",
    },
    moved: {
      title:
        "Diese Elemente können auf diesem Display Position oder Größe nicht behalten",
      help: "Sie liegen zu weit außerhalb oder sind zu groß und erscheinen näher oder kleiner.",
    },
  },

  orientation: {
    title: "Wo beim Display oben ist",
    start: "Herausfinden, wo oben ist",
    offer: (device: string): string =>
      `Studio sendet eine Karte mit einer Zahl in jeder Ecke an ${device}.`,
    replaces:
      "Sie ersetzt das Bild auf dem Display und bleibt dort, bis du ein Dashboard sendest.",
    send: "Karte senden",
    sendAgain: "Erneut senden",
    sending: "Wird gesendet…",
    question: "Sieh auf dein Display. Welche Zahl steht oben links?",
    asleep:
      "Schläft das Display, kann es einige Minuten dauern, bis es die Karte zeigt.",
    answered:
      "Die Drehung ist eingestellt. Die Karte bleibt auf dem Display, bis du ein Dashboard sendest.",
    notAvailable:
      "Das Display ist nicht verfügbar. Studio kann daher keine Karte senden, um herauszufinden, wo oben ist.",
    failed: "Die Karte konnte nicht an das Display gesendet werden",
  },

  yamlFile: {
    invalid: (line: number): string =>
      `Das ist kein gültiges YAML. Sieh dir Zeile ${line} an.`,
    otherVersion:
      "Die Datei ist nicht für YAML 1.2 gemacht, die Version, die Studio liest",
    severalDocuments:
      "Die Datei enthält mehr als ein YAML-Dokument. Eine Datei darf nur ein Dashboard enthalten.",
    tooManyValues: "Die Datei hat zu viele Werte für ein Dashboard",
    templateWithoutQuotes: (line: number): string =>
      `Zeile ${line} hat eine Vorlage ohne Anführungszeichen. ` +
      "Setze Text mit {{ }} oder {% %} in Anführungszeichen.",
    repeatedKey: (line: number): string =>
      `Zeile ${line} wiederholt einen Namen, den es an derselben Stelle schon gibt`,
    keyIsNotText: (line: number): string =>
      `Zeile ${line} hat einen Namen, der kein Text ist. Setze ihn in Anführungszeichen.`,
    tag: (line: number): string =>
      `Zeile ${line} hat ein YAML-Tag (!), das in einer Dashboard-Datei nicht erlaubt ist`,
    reference: (line: number): string =>
      `Zeile ${line} hat einen YAML-Verweis (*). Schreibe aus, wofür er steht.`,
  },

  header: {
    settings: (display: string): string =>
      `Dashboard-Einstellungen: ${display}`,
    help: "Tastenkürzel",
    exportDashboard: "Exportieren",
    exportTitle: "Dieses Dashboard als Datei herunterladen",
    exportAs: "Exportieren als",
    formats: { json: "JSON-Datei", yaml: "YAML-Datei" },
    importDashboard: "Importieren",
    importTitle: "Die Elemente durch die einer Dashboard-Datei ersetzen",
    dashboards: "Dashboards",
    name: "Dashboard-Name",
    view: "Dashboard-Ansicht",
    design: "Entwurf",
    yaml: "YAML",
    code: "ODL",
    setDraft: "Als Entwurf markieren",
    setReady: "Als fertig markieren",
    sendToDevice: "An Gerät senden",
    sendingToDevice: "Wird gesendet…",
  },

  sendMenu: {
    others: "An andere Displays senden",
    choose: "Senden an…",
    heading: "Senden an",
    send: (count: number): string =>
      count > 1 ? `An ${count} Displays senden` : "Senden",
    sameWayRound:
      "Das Dashboard ist für alle Displays gleich herum gedreht. " +
      "Dupliziere es für ein Display, das anders herum hängt.",
    otherColors: "Diese haben andere Farben als das Dashboard:",
    otherSizes: "Displays mit einer anderen Größe stehen nicht in der Liste.",
    unavailable: (names: string): string => `Gerade nicht erreichbar: ${names}`,
  },

  panels: {
    label: "Bereiche",
    add: "Hinzufügen",
    properties: "Eigenschaften",
    close: "Bereich schließen",
    height: "Höhe des Bereichs",
    edit: "Bearbeiten",
  },

  library: {
    containers: "Container",
    container: "Container",
    containerHint: "Enthält andere Elemente und bewegt sie gemeinsam.",
    sections: {
      text: "Text",
      shapes: "Formen",
      media: "Symbole & Medien",
      data: "Daten",
      debug: "Werkzeuge",
    },
    collapseSection: (name: string): string => `Einklappen ${name}`,
    expandSection: (name: string): string => `Ausklappen ${name}`,
    title: "Bibliothek",
    heading: "Elemente",
    expand: "Elementkatalog ausklappen",
    collapse: "Elementkatalog einklappen",
    search: "Widgets und Primitive durchsuchen",
    searchPlaceholder: "Elemente durchsuchen…",
    widgets: "Widgets",
    primitives: "Primitive",
    insertFileHint:
      "Fügt eine Gruppe oder einen Container ein, der aus einem Dashboard exportiert wurde.",
    noWidgets: "Keine passenden Widgets",
    reloadWidgets: "Widgets neu laden",
    userWidget: "eigenes",
    widgetErrors: (count: number): string =>
      `${count} ${count === 1 ? "Widget-Paket konnte" : "Widget-Pakete konnten"} nicht geladen werden`,
    widgetsReloaded: (loaded: number, failed: number): string =>
      failed === 0
        ? `Widgets neu geladen — ${loaded} geladen`
        : `Widgets neu geladen — ${loaded} geladen, ${failed} fehlgeschlagen`,
    reloadFailed: "Die Widgets konnten nicht neu geladen werden",
    reloadHangs: (folder: string, seconds: string, path: string): string =>
      `Das Paket „${folder}“ war nach ${seconds} Sekunden nicht fertig geladen. ` +
      `Kein Widget wurde geändert. Repariere oder lösche den Ordner ${path} von Hand ` +
      "und lade die Widgets dann neu.",
    reloadBusy: (seconds: string): string =>
      `Die Widgets wurden nicht innerhalb von ${seconds} Sekunden neu geladen. Home ` +
      "Assistant war zu beschäftigt oder der Datenträger zu langsam. Kein Widget wurde " +
      "geändert. Versuche es noch einmal, oder starte Home Assistant neu, wenn das " +
      "nicht hilft.",
    conversionFailed:
      "Die Widgets konnten nicht auf ihre neue Version gebracht werden. Nichts ist verloren: Lade die Widgets neu, um es noch einmal zu versuchen.",
    noMatches: "Keine passenden Elemente",
    entryHint: (description: string): string =>
      `${description} Zum Hinzufügen klicken oder ziehen.`,
  },

  structure: {
    position: (name: string, place: number, count: number): string =>
      `${name}: ${place} von ${count}`,
    moveTitle: (name: string): string => `${name} verschieben?`,
    moveBody:
      "Diese Einstellungen stammen aus YAML und haben am neuen Platz keine Bedeutung. Sie werden entfernt.",
    move: "Verschieben",
    pasteTitle: "Ohne diese Einstellungen einfügen?",
    pasteBody:
      "Sie stammen aus YAML und haben am neuen Platz keine Bedeutung. Die eingefügten Elemente haben sie nicht.",
    moveFailed: "Das Element konnte nicht verschoben werden",
    pictureLate:
      "Das Bild wird noch gezeichnet. Versuche es gleich noch einmal.",
    pictureMissing:
      "Wo die Elemente liegen, ist erst wieder bekannt, wenn das Bild gezeichnet werden kann.",
    pasteFailed: "Die Elemente konnten nicht eingefügt werden",
    root: (count: number): string =>
      `Stammebene (${count} ${count === 1 ? "Widget" : "Widgets"})`,
    rootName: "Stammebene",
    breadcrumb: "Gruppe in Bearbeitung",
    exit: "Verlassen",
    container: "Container",
    group: "Gruppe",
    groupBadge: "Gruppe",
    search: "Ebenen suchen",
    searchPlaceholder: "Ebenen suchen …",
    rename: "Elementname",
    collapseRow: (name: string): string => `${name} einklappen`,
    expandRow: (name: string): string => `${name} ausklappen`,
    title: "Struktur",
    heading: "Elemente",
    collapse: "Inspektor einklappen",
    empty: "Ziehe Widgets oder Primitive auf die Fläche.",
    widget: "Widget",
    reorderTitle: "Ebene neu anordnen",
    reorder: (name: string): string => `${name} neu anordnen`,
  },

  templates: {
    title: "Vorlagen",
    unnamed: "Vorlage ohne Namen",
    name: "Name",
    empty:
      "Noch keine Vorlagen. Wähle „Als Vorlage speichern…“ im Kontextmenü einer Gruppe.",
    unreadable:
      "Die Vorlagen lassen sich nicht lesen. Die Datei bleibt, wie sie ist. Es lässt sich " +
      "keine speichern, bis sie repariert oder aus einer Sicherung wiederhergestellt ist.",
    hint: (name, size) =>
      `${name}, ${size}. Klicken oder ziehen, um eine Kopie hinzuzufügen.`,
    actionsFor: (name) => `Aktionen für die Vorlage „${name}“`,
    brokenTile: "Nicht verwendbar",
    brokenHint: (name) =>
      `„${name}“ lässt sich nicht verwenden. Klicken, um den Grund zu sehen.`,
    broken: (name, reason) =>
      `Die Vorlage „${name}“ lässt sich nicht verwenden: ${reason}. ` +
      "In ihrem Menü kannst du sie als Datei exportieren oder löschen.",
    save: {
      heading: "Als Vorlage speichern",
      body:
        "Eine Kopie der Gruppe kommt in die Bibliothek, für jedes Dashboard. " +
        "Spätere Änderungen an der einen ändern die andere nicht.",
      confirm: "Speichern",
    },
    rename: {
      heading: "Vorlage umbenennen",
      body: "Gruppen, die schon auf einem Dashboard sind, behalten ihren Namen.",
      confirm: "Umbenennen",
    },
    delete: {
      heading: (name) => `Vorlage „${name}“ löschen?`,
      body:
        "Das lässt sich nicht rückgängig machen. Dashboards mit einer Kopie davon bleiben, " +
        "wie sie sind.",
      confirm: "Löschen",
    },
    saved: (name) => `Vorlage „${name}“ gespeichert`,
    alsoSave: "Auch als Vorlage speichern",
    alsoFailed: (reason) =>
      `Die Gruppe wurde eingefügt, aber nicht als Vorlage gespeichert. ${reason}`,
    placeUnknown:
      "Die Vorlage wurde nicht gespeichert, weil Studio nicht herausfinden konnte, wie der " +
      "Container die Gruppe anordnet. Versuche es gleich noch einmal.",
    stopped:
      "Die Vorlage wurde nicht eingefügt, weil du mit etwas anderem weitergemacht hast. " +
      "Du kannst sie noch einmal hinzufügen.",
    failures: {
      gone: "Diese Vorlage gibt es nicht mehr.",
      nameExists:
        "Es gibt schon eine Vorlage mit diesem Namen. Wähle einen anderen.",
      nameMissing: "Gib einen Namen ein, der nicht zu lang ist.",
      tooMany: (limit) =>
        `Es sind höchstens ${limit} Vorlagen möglich. Lösche zuerst eine.`,
      tooLarge:
        "Diese Gruppe ist zu groß für eine Vorlage. Du kannst sie als Datei exportieren.",
    },
  },

  groupFile: {
    eyebrow: "Aus Datei einfügen",
    heading: "Gruppe einfügen",
    confirm: "Einfügen",
    adjusted:
      "Die Gruppe wurde für ein größeres Display erstellt. Sie wurde verkleinert oder verschoben, damit sie auf dieses passt.",
    templated: {
      title: "Von einem Ausdruck gesteuert",
      help: "Position oder Größe dieser Elemente wird von einem Ausdruck gesteuert und wurde nicht verkleinert. Prüfe sie, wenn du die Gruppe eingefügt hast.",
    },
    minimum: {
      title: "Schon so klein wie möglich",
      help: "Diese Elemente können nicht so klein werden wie der Rest der Gruppe. Teile der Gruppe können abgeschnitten sein.",
    },
    stopped:
      "Die Gruppe wurde nicht eingefügt, weil du mit etwas anderem weitergemacht hast. " +
      "Du kannst die Datei noch einmal auswählen.",
    exportFailed: (name: string): string =>
      `„${name}“ konnte nicht exportiert werden`,
    placeUnknown: (name: string): string =>
      `„${name}“ wurde nicht exportiert, weil Studio nicht herausfinden konnte, wie der ` +
      "Container darum es anordnet. Versuche es gleich noch einmal.",
    isDashboard:
      "Diese Datei enthält ein ganzes Dashboard und keine Gruppe. " +
      "Verwende „Importieren“ oben im Dashboard oder in der Liste der Dashboards.",
    isGroup:
      "Diese Datei enthält eine Gruppe und kein ganzes Dashboard. Öffne ein erweitertes " +
      "Dashboard und verwende „Aus Datei einfügen…“ in der Bibliothek.",
    notAGroupFile: "Das ist keine Datei mit einer Gruppe",
    tooManyElements: (limit: number): string =>
      `Die Gruppe hat zu viele Elemente. Ein Dashboard kann höchstens ${limit} haben.`,
    tooDeep: (limit: number): string =>
      `Die Gruppe hat zu viele Container ineinander. Höchstens ${limit} sind möglich.`,
    invalid: (reason: string): string =>
      `Die Gruppe in dieser Datei kann nicht verwendet werden: ${reason}`,
  },

  conversion: {
    title: (name: string): string => `„${name}“ in Elemente umwandeln?`,
    becomes: (count: number): string =>
      count === 1
        ? "Daraus wird eine Gruppe mit einem Element, das du bearbeiten kannst."
        : `Daraus wird eine Gruppe mit ${count} Elementen, die du einzeln bearbeiten kannst.`,
    curve: "Aus der Kurve werden viele kurze Linien.",
    values: "Die Werte bleiben so, wie sie jetzt sind.",
    valuesWithImage:
      "Die Werte bleiben so, wie sie jetzt sind. " +
      "Nur ein Bild, das von einer Adresse geladen wird, kann sich noch ändern.",
    keepsTemplate:
      "Der Ausdruck für „Sichtbarkeit“ bleibt. " +
      "Die Gruppe kann also weiterhin erscheinen und verschwinden.",
    keepsCondition:
      "Ob sie sichtbar ist, hängt weiterhin von derselben Entität ab.",
    canUndo: "Du kannst das rückgängig machen.",
    convert: "Umwandeln",
    preparing: "Elemente werden vorbereitet…",
    noAnswer: (name: string): string =>
      `Es kam keine Antwort. Deshalb wurde „${name}“ nicht umgewandelt. ` +
      "Versuche es noch einmal, sobald Home Assistant wieder da ist.",
    stopped: (name: string): string =>
      `„${name}“ wurde nicht umgewandelt, weil du mit etwas anderem weitergemacht hast. ` +
      "Du kannst es erneut starten.",
    failed: (name: string): string =>
      `„${name}“ konnte nicht umgewandelt werden`,
    changed: (name: string): string =>
      "Das Dashboard wurde inzwischen geändert. " +
      `Deshalb wurde „${name}“ nicht umgewandelt. Versuche es noch einmal.`,
    sourcesMissing: (name: string): string =>
      `Wähle zuerst die Quellen von „${name}“. Noch gibt es nichts umzuwandeln.`,
    sourcesGone: (name: string, sources: string): string =>
      `„${name}“ kann nicht umgewandelt werden. ` +
      `Home Assistant kennt ${sources} nicht. ` +
      "Wähle zuerst andere Quellen.",
    oneSourceGone: (name: string): string =>
      `„${name}“ kann nicht umgewandelt werden, weil es eine seiner Quellen nicht mehr gibt. ` +
      "Wähle zuerst eine andere.",
    nothing: (name: string): string =>
      `„${name}“ zeichnet gerade nichts. Es gibt nichts umzuwandeln.`,
    tooMany: (name: string, count: string, room: string): string =>
      `„${name}“ hat ${count} Elemente. In diesem Dashboard ist Platz für ${room}.`,
    tooSlow: (name: string, seconds: string): string =>
      `„${name}“ wurde nicht umgewandelt, weil es länger als ${seconds} Sekunden dauert.`,
    notStorable: (name: string, reason: string): string =>
      `„${name}“ kann nicht umgewandelt werden. ${reason}`,
    reasons: {
      outOfRange: (
        type: string,
        field: string,
        value: string,
        minimum: string,
        maximum: string
      ): string =>
        `„${field}“ eines Elements vom Typ „${type}“ wäre ${value}. ` +
        `Möglich ist nur ${minimum} bis ${maximum}.`,
      invalidField: (type: string, field: string): string =>
        `Ein Element vom Typ „${type}“ kann sein Feld „${field}“ nicht speichern.`,
      unknownType: (type: string): string =>
        `Es gibt kein Element vom Typ „${type}“.`,
      looksDifferent: "Die Elemente würden anders aussehen.",
      elementLooksDifferent: (type: string): string =>
        `Ein Element vom Typ „${type}“ würde anders aussehen.`,
      cannotBeDrawn: (type: string): string =>
        `Ein Element vom Typ „${type}“ lässt sich einzeln nicht zeichnen.`,
      liveData: "Sein Diagramm würde neue Daten zeigen.",
      template:
        "Sein Ausdruck für „Sichtbarkeit“ muss ein einziges {{ … }} sein, denn nur das kann eine Gruppe haben.",
      tooDeep: (most: string): string =>
        `Container können höchstens ${most} Ebenen tief verschachtelt sein.`,
      otherLayout:
        "Der Container darum würde seine Elemente dann anders anordnen.",
      invalidDashboard: "Das Dashboard wäre mit seinen Elementen nicht gültig.",
    },
  },

  inspector: {
    batteryMark: (display: string): string =>
      `Die Batterie von ${display || "diesem Display"} ist schwach. Studio setzt das Zeichen oben rechts ins Bild. ` +
      "Ausschalten kannst du es in den Einstellungen unter Displays: Öffne dort das Display und dann „Mehr“.",
    background: "Hintergrund",
    backgroundEnabled: "Hintergrund",
    backgroundFill: "Füllung",
    backgroundOutline: "Umriss",
    backgroundWidth: "Umrissbreite",
    backgroundRadius: "Eckenradius",
    kindContainer: "Container",
    kindGroup: "Gruppe",
    groupedChip: "Gruppiert",
    selectedElements: (count: number): string => `${count} Elemente`,
    selectionHint:
      "Gemeinsam verschieben, ausblenden, sperren oder löschen. Gruppieren Sie sie, damit sie ein Element bleiben.",
    boundingBox: "Begrenzungsrahmen",
    sharedSettings: "Gemeinsame Einstellungen",
    mixed: "Verschieden",
    mixedField: (field: string): string => `${field}: verschieden`,
    setTo: (field: string, value: string): string =>
      `${field} auf „${value}“ setzen`,
    lockedElements: (count: number): string =>
      count === 1
        ? "1 Element ist gesperrt und bleibt, wie es ist."
        : `${count} Elemente sind gesperrt und bleiben, wie sie sind.`,
    drivenElements: (count: number): string =>
      count === 1
        ? "1 Element bleibt, wie es ist: Hier entscheidet eine Vorlage oder eine Regel."
        : `${count} Elemente bleiben, wie sie sind: Hier entscheidet eine Vorlage oder eine Regel.`,
    advanced: "Erweitert",
    reset: "zurücksetzen",
    resetSlider: (field: string): string => `${field} auf 0 zurücksetzen`,
    resetTitle: (section: string): string =>
      `${section} auf Standard zurücksetzen`,
    changed: "Vom Standard abweichend",
    alignInParent: "Im Elternelement ausrichten",
    expand: "Inspektor ausklappen",
    rail: "Ebenen",
    resize: "Breite des Inspektors ändern",
    dashboard: "Dashboard",
    dashboardHint: "Einstellungen des Arbeitsbereichs",
    workingAreaHelp:
      "Der Rand legt den sicheren Bearbeitungsbereich fest. Das Einrasten richtet Bewegen und Skalieren an ganzen Pixeln aus.",
    automaticLayout:
      "Dieses Element ist in einer automatischen Anordnung. Zieh es auf der Arbeitsfläche, um es zu verschieben. Die Größe änderst du im Tab YAML.",
    automaticSelection:
      "Eine automatische Anordnung ist ausgewählt. Wähle ein einzelnes Element, um seine Anordnung zu ändern, oder nutze den Tab YAML.",
    fullWidth: "Ganze Breite",
    fullHeight: "Ganze Höhe",
    rotation: "Drehung",
    shrink: "Verkleinern, bis es passt",
    shrinkHelp: "Der Text wird kleiner, bis er in sein Feld passt.",
    notDrawn: "Möglich, sobald der Text im Bild ist.",
    beforeTurning: "Position und Größe gelten vor dem Drehen.",
    fullSideHelp:
      "Passt sich an, wenn du das Display drehst oder ein anderes wählst. Der äußere Rand bleibt frei.",
    automaticInGroup:
      "Die Größe dieser Gruppe lässt sich nicht ändern, weil eine automatische Anordnung in ihr ist.",
    unplaced:
      "Dieses Element ist ausgeblendet oder hat keinen Rahmen. Es lässt sich auf der Arbeitsfläche weder verschieben noch skalieren.",
    layout: "Layout",
    widgetSettings: "Widget-Einstellungen",
    exampleData: "Beispieldaten",
    exampleHint:
      "Beispieldaten. Wähle eigene Quellen aus. Bis dahin zeigt das Display einen Hinweis.",
    dataSources: "Datenquellen",
    widgetNotConverted: (type: string): string =>
      `Das Widget ${type} hat eine neue Version. ` +
      "Du kannst seine Einstellungen ändern, sobald es umgestellt ist.",
    widgetMissing: (type: string): string =>
      `Das Widget ${type} ist nicht installiert. ` +
      "Es behält seine Einstellungen und wird wieder gezeichnet, sobald das Paket zurückkehrt.",
    appearance: "Darstellung",
    diagnostics: "Render-Diagnose",
    locked: "Position ist gesperrt",
    unlock: "Entsperren",
    unlockElement: "Elementposition entsperren",
    kindWidget: "Widget",
    kindPrimitive: "ODL-Primitiv",
    subtitle: (kind: string, locked: boolean): string =>
      `${kind} · ${locked ? "Position gesperrt" : "bearbeitbar"}`,
    metrics: {
      queue: "Warteschlange",
      data: "Daten",
      compile: "Kompilieren",
      render: "Rendern",
      encode: "Kodieren",
      total: "Gesamt",
    },
  },

  layoutRules: {
    layout: "Anordnung",
    choices: {
      absolute: "Absolut",
      row: "Zeile",
      column: "Spalte",
      grid: "Raster",
      masonry: "Masonry",
    },
    help: {
      absolute: "Jedes Element bleibt, wo du es hinlegst.",
      row: "Elemente nebeneinander, von links nach rechts.",
      column: "Elemente untereinander, von oben nach unten.",
      grid: "Elemente in Spalten, Zeile für Zeile.",
      masonry: "Elemente in Spalten, jedes dort, wo zuerst Platz ist.",
    },
    refused: (name: string, layout: string): string => {
      const names: Record<string, string> = {
        absolute: "einem Container",
        row: "einer Zeile",
        column: "einer Spalte",
        grid: "einem Raster",
        masonry: "einem Masonry-Layout",
      };
      return `${name} kann nicht in ${names[layout] ?? layout} sein.`;
    },
    refusedBecause: (field: string, label: string): string => {
      if (field === "type") return "Dieser Typ braucht einen festen Platz.";
      if (field === "rotation") return "Das Element ist gedreht.";
      if (field === "visible") {
        return "Seine Sichtbarkeit ist kein einzelner Ausdruck.";
      }
      return `Ein Ausdruck bestimmt den Wert von ${label}.`;
    },
    notSingle: (label: string): string =>
      `Der Wert von ${label} ist kein einzelner Ausdruck.`,
    unturnable: (name) =>
      `„${name}“ lässt sich beim Hinein- oder Herausnehmen nicht mitdrehen. Das geht nie bei ` +
      "„Debug grid“ und bei Elementen, deren Position oder Drehung ein Ausdruck bestimmt.",
    rotatedApart:
      "Diese Elemente sind nicht alle im selben gedrehten Container. Verschiebe sie einzeln.",
    groupFirst: "Gruppiere es zuerst.",
    groupOutside:
      "Füge es außerhalb des Containers hinzu und gruppiere es dort zuerst.",
    secondGrid:
      "Ein Dashboard kann „Debug grid“ nur einmal haben, und hier wäre es zweimal da. Entferne zuerst eines davon.",
    lockedContainer: (name: string): string =>
      `${name} ist gesperrt. Entsperre den Container, um etwas hineinzulegen.`,
    tooDeep: (name: string, levels: number): string =>
      `${name} passt dort nicht hin. Container gehen höchstens ${levels} Ebenen tief.`,
    groupTooDeep: (levels: number): string =>
      `Diese Elemente lassen sich nicht gruppieren. ` +
      `Container gehen höchstens ${levels} Ebenen tief.`,
    groupTooLarge:
      "Diese Elemente liegen zu weit auseinander. Eine Gruppe kann höchstens doppelt so breit und doppelt so hoch wie das Display sein.",
    groupTooFar:
      "Die Gruppe würde zu weit außerhalb des Displays beginnen. Schiebe die Elemente zuerst näher.",
    ungroupedTooFar: (name: string): string =>
      `${name} läge zu weit außerhalb des Displays. ` +
      "Schiebe die Gruppe näher an das Display und hebe die Gruppierung dann auf.",
    changeFailed: "Die Anordnung konnte nicht geändert werden",
    looksDifferent: (names: string): string =>
      `Diese Elemente können jetzt anders aussehen: ${names}`,
    gap: "Abstand",
    padding: "Innenabstand",
    gaps: "Abstände einzeln",
    rowGap: "Zeilenabstand",
    columnGap: "Spaltenabstand",
    gapUnused:
      "Der Abstand hat keine Wirkung, weil beide Abstände einen eigenen Wert haben.",
    horizontal: "Horizontal",
    vertical: "Vertikal",
    left: "Links",
    center: "Mitte",
    right: "Rechts",
    top: "Oben",
    bottom: "Unten",
    spread: "Verteilen",
    stretch: "Strecken",
    wrap: "Umbrechen",
    columns: "Spalten",
    fill: "Rest füllen",
    span: "Spalten breit",
    rowSpan: "Zeilen hoch",
    placedByContainer:
      "Der Container bestimmt den Platz. Um die Reihenfolge zu ändern, zieh das Element auf der Arbeitsfläche oder in der Struktur, oder wähle es auf der Arbeitsfläche aus und drücke eine Pfeiltaste.",
    limits: "Kleinste und größte Größe",
    minWidth: "Kleinste Breite",
    maxWidth: "Größte Breite",
    minHeight: "Kleinste Höhe",
    maxHeight: "Größte Höhe",
    auto: "Auto",
    noLimit: "Keine Grenze",
    unitOf: (field: string): string => `Einheit: ${field}`,
    resetSize: (field: string): string => `${field} auf Auto zurücksetzen`,
    removeLimit: (field: string): string => `${field} entfernen`,
    custom: (value: string): string => `Eigene: ${value}`,
    replaceColumns: (count: number): string =>
      count === 1 ? "1 Spalte verwenden" : `${count} gleiche Spalten verwenden`,
    replacePadding: (pixels: number): string =>
      `Auf allen Seiten ${pixels} px verwenden`,
    fromYaml: "In YAML eingestellt",
    remove: "Entfernen",
    removeRule: (rule: string): string => `${rule} entfernen`,
    changeTitle: (name: string): string => `Anordnung von ${name} ändern?`,
    changeBody:
      "Diese Einstellungen stammen aus YAML und haben in der neuen Anordnung keine Bedeutung. Sie werden entfernt.",
    change: "Anordnung ändern",
    discarded: (name: string, rule: string, value: string): string =>
      `${name}: ${rule} ${value}`,
    rules: {
      columns: "Spalten",
      rows: "Zeilen",
      padding: "Innenabstand",
      aspect_ratio: "Seitenverhältnis",
      grow: "Wachsen",
      shrink: "Schrumpfen",
      align_self: "Eigene Ausrichtung",
    },
  },

  expression: {
    tooLong: "Das ist zu lang für einen Ausdruck, darum ändert sich nichts.",
    scalingLocked: (names: string): string =>
      `Die Gruppe kann nicht skaliert werden: Position oder Größe von ${names} ` +
      `wird von einem Ausdruck bestimmt`,
    toggleLabel: (field: string): string => `Ausdruck für ${field}`,
    toggleTooltip: "Ausdruck (oder { eingeben)",
    visibleLabel: "Sichtbarkeit",
    alwaysVisible: "Immer sichtbar",
    now: (value: string): string => `Jetzt: ${value}`,
    nowShown: "Jetzt: sichtbar",
    nowHidden: "Jetzt: ausgeblendet",
    positionLocked: (fields: string): string =>
      `Die Position wird von einem Ausdruck bestimmt (${fields})`,
    cornerFields: "Ecken bearbeiten",
    derivedFields: "Position und Größe bearbeiten",
  },

  /** The columns and rows that elements can snap to instead of the snap size. */
  columnGrid: {
    snapTo: "Einrasten an",
    toPixels: "Pixeln",
    toColumns: "Spalten",
    columns: "Spalten",
    rows: "Zeilen",
    margin: "Rand",
    gap: "Abstand",
    size: (width: string, height: string): string =>
      `Eine Spalte ist ${width} breit und eine Zeile ${height} hoch.`,
    noRoom:
      "Für diese Spalten und Zeilen ist kein Platz. Bis dahin rasten Elemente an Pixeln ein. Wähle weniger, oder einen kleineren Rand oder Abstand.",
    help: "Die Spalten liegen innerhalb des äußeren Rands. Sie helfen nur beim Platzieren und sind in keinem Bild. Elemente in einem Container rasten weiter an Pixeln ein. Den Rasterschritt dafür findest du unter Dashboard-Einstellungen → Erweiterte Display-Optionen.",
    snap: (columns: number, rows: number): string =>
      `Einrasten ${columns} × ${rows}`,
    shownTitle:
      "Die Spalten immer zeigen. Sonst erscheinen sie, während du etwas verschiebst oder seine Größe änderst.",
  },

  canvas: {
    fillsDisplay:
      "Füllt das Display. Um ihn zu verschieben oder seine Größe zu ändern, schalte „Ganze Breite“ oder „Ganze Höhe“ aus.",
    menuLabel: "Canvas-Aktionen",
    hiddenBy: (display: string): string =>
      display ? `Vom Rahmen verdeckt: ${display}` : "Vom Rahmen verdeckt",
    enterGroupHint: "Enter / Doppelklick zum Bearbeiten",
    rendering: "Wird gerendert…",
    previewAlt: "Vom Backend gerenderte Display-Vorschau",
    hidden: "Ausgeblendet",
    layers: (count: number): string =>
      `${count} ${count === 1 ? "Ebene" : "Ebenen"}`,
    padding: (pixels: number): string => `Rand ${pixels}px`,
    snap: (pixels: number): string => `Einrasten ${pixels}px`,
    arrangeLabel: "Auswahl anordnen",
    alignToSelection: "An der Auswahl ausrichten",
    alignToParent: "Am Container oder Arbeitsbereich ausrichten",
    grid: "Raster",
    gridTitle: "Punkte des Einrastrasters zeigen",
    originalColors: "Ohne Farbumwandlung zeigen",
    pan: "Verschieben",
    panTitle:
      "Verschieben: Mausrad bewegt die Ansicht, Strg + Mausrad zoomt. Aus: Mausrad zoomt.",
    addPoint: (name: string, number: number): string =>
      `Punkt zu ${name} nach Punkt ${number} hinzufügen`,
    pointHandle: (name: string, number: number): string =>
      `Punkt ${number} von ${name} verschieben`,
    rotateHandle: (name: string): string => `${name} drehen`,
    resizeHandle: (name: string, side: string): string =>
      `${name} von ${side} skalieren`,
    sides: {
      nw: "Nordwesten",
      n: "Norden",
      ne: "Nordosten",
      e: "Osten",
      se: "Südosten",
      s: "Süden",
      sw: "Südwesten",
      w: "Westen",
    },
  },

  touch: {
    title: "Touch",
    area: "Touch-Fläche",
    name: "Name",
    help: (limit: number): string =>
      `Home Assistant bekommt jedes Antippen unter diesem Namen (höchstens ${limit} Zeichen). ` +
      "Flächen mit gleichem Namen bewirken dasselbe. " +
      "Nach dem Umbenennen ändere den Namen auch in ihren Regeln. " +
      "Dafür braucht es ein Display mit Touch und OpenDisplay aus HACS. " +
      "Im Schlaf spürt das Display keine Berührung.",
    show: "Touch-Flächen anzeigen",
    reserved: (name: string): string =>
      `„${name}“ hat in Home Assistant eine andere Bedeutung. Wähle einen anderen Namen.`,
    tooMany: (limit: number): string =>
      `Ein Dashboard kann höchstens ${limit} Touch-Flächen haben.`,
    areaNamed: (name: string): string => `Touch-Fläche ${name}`,
    swipes: {
      swipe_left: "Nach links wischen",
      swipe_right: "Nach rechts wischen",
      swipe_up: "Nach oben wischen",
      swipe_down: "Nach unten wischen",
    },
    makeRule: "Regel dafür erstellen",
    whichDisplay: "Für welches Display?",
    saveFirst:
      "Speichere zuerst das Dashboard. Dann kannst du eine Regel für diesen Namen erstellen.",
    noDisplay: "Bei keinem passenden Display ist Touch aktiviert.",
    missing: (name: string): string =>
      `Kein Dashboard für dieses Display hat eine Touch-Fläche „${name}“.`,
  },

  zoom: {
    out: "Verkleinern",
    in: "Vergrößern",
    reset: "Zurücksetzen",
    fit: "Einpassen",
  },

  warnings: {
    contentOverflow: {
      width: (name: string, excess: number): string =>
        `${name}: Der Inhalt braucht ${excess} px mehr Breite`,
      height: (name: string, excess: number): string =>
        `${name}: Der Inhalt braucht ${excess} px mehr Höhe`,
    },
    belowMinimumSize: {
      width: (name: string, required: number, available: number): string =>
        `${name}: Das Widget braucht ${required} px Breite und hat ${available} px`,
      height: (name: string, required: number, available: number): string =>
        `${name}: Das Widget braucht ${required} px Höhe und hat ${available} px`,
    },
    textOverflow: {
      width: (name: string, excess: number): string =>
        `${name}: Der Text braucht ${excess} px mehr Breite`,
      height: (name: string, excess: number): string =>
        `${name}: Der Text braucht ${excess} px mehr Höhe`,
    },
    lowContrast: (name: string): string =>
      `${name}: auf diesem Display schwer zu lesen. Die Farbe ist der dahinter zu ähnlich.`,
    lowContrastInside: (name: string): string =>
      `Ein Text oder Symbol in ${name} ist auf diesem Display schwer zu lesen. ` +
      "Die Farbe ist der dahinter zu ähnlich.",
    invisible: (name: string): string =>
      `${name}: auf diesem Display kaum zu sehen. Die Farbe ist fast dieselbe wie dahinter.`,
    invisibleInside: (name: string): string =>
      `Ein Text oder Symbol in ${name} ist auf diesem Display kaum zu sehen. ` +
      "Die Farbe ist fast dieselbe wie dahinter.",
    select: "Auswählen",
    selectNamed: (name: string): string => `${name} auswählen`,
    withDroppedParts: (text: string): string =>
      `${text}. Einige Teile werden nicht gezeichnet.`,
    elementsDropped: (name: string): string =>
      `${name}: Teile außerhalb des Rahmens werden nicht gezeichnet`,
    frameEmpty: {
      width: (name: string): string =>
        `${name}: Die Breite ist 0 px, deshalb wird nichts gezeichnet`,
      height: (name: string): string =>
        `${name}: Die Höhe ist 0 px, deshalb wird nichts gezeichnet`,
    },
    widgetNotInstalled: (name: string, widget: string): string =>
      `${name}: Das Widget ${widget} ist nicht installiert`,
    widgetSlow: (name: string, budget: number): string =>
      `${name}: Das Zeichnen des Widgets hat länger als ${budget} ms gedauert`,
    widgetFailed: (name: string, message: string): string =>
      `${name}: Das Widget konnte nicht gezeichnet werden. ${message}`,
    entityMissing: (name: string, entity: string): string =>
      `${name}: Home Assistant hat keine Entität ${entity}`,
    elementFailed: (name: string, message: string): string =>
      `${name}: weggelassen, weil es nicht gezeichnet werden kann. ${message}`,
    fontNotInstalled: (
      name: string,
      font: string,
      replacement: string
    ): string =>
      `${name}: Die Schrift ${font} ist nicht installiert, daher wird ${replacement} verwendet`,
    sourceFailedWithOldData: (
      source: string,
      message: string,
      age: number
    ): string =>
      `${source}: ${message}, es werden Daten von ${timeAgo(age, "de")} gezeigt`,
    imageFailed: (url: string, message: string): string =>
      `Bild ${url}: ${message}`,
    recorderNotRunning: "Verlaufsdiagramm: Der Recorder läuft nicht",
    historyEmpty: (entities: string): string =>
      `Verlaufsdiagramm: Kein Verlauf mit Zahlen für ${entities}`,
    historyFailed: (message: string): string =>
      `Verlaufsdiagramme fehlen: ${message}`,
    unknown: (name: string | undefined, code: string): string =>
      name
        ? `${name}: Unbekannter Hinweis ${code}`
        : `Unbekannter Hinweis ${code}`,
    several: (count: number): string =>
      `${count} Hinweise zu diesem Dashboard. Die Code-Ansicht listet sie auf.`,
    count: (count: number): string =>
      count === 1 ? "1 Hinweis" : `${count} Hinweise`,
  },

  code: {
    eyebrow: "Erzeugte Ausgabe",
    title: "Erzeugtes ODL-YAML",
    description:
      "Schreibgeschützte Ausgabe, erzeugt aus dem aktuellen Dashboard. Werte von Entitäten sind die von diesem Moment.",
    copyLabel: "Erzeugtes ODL-YAML kopieren",
    yaml: "Erzeugtes ODL-YAML",
    copy: {
      idle: "YAML kopieren",
      copied: "Kopiert",
      failed: "Kopieren fehlgeschlagen",
    },
    status: {
      copied: "YAML in die Zwischenablage kopiert",
      failed: "Kein Zugriff auf die Zwischenablage",
    },
    automaticLayout:
      "Die Positionen entsprechen dem aktuellen Layout. Verwende das Dashboard-YAML oder die Medienquelle, damit sich das Layout weiter automatisch anpasst.",
  },

  yaml: {
    eyebrow: "Alle Einstellungen",
    title: "Dashboard-YAML",
    description:
      "Ändere alles an diesem Dashboard. „Übernehmen“ aktualisiert den Entwurf in einem Schritt, den du rückgängig machen kannst. Gespeichert wird getrennt davon. Kommentare bleiben nicht erhalten.",
    text: "Dashboard-YAML",
    pending: "Deine Änderungen sind noch nicht übernommen.",
    leaveTitle: "YAML-Änderungen übernehmen?",
    leaveBody: "Deine Änderungen am YAML sind noch nicht im Dashboard.",
    discard: "Änderungen verwerfen",
    reviewTitle: "Neue Webadressen prüfen",
    displayUnlinked:
      "Dieses Dashboard ist nicht mehr mit seinem Display verbunden, weil sich die Größe geändert hat.",
    addressStays:
      "Ein Widget verwendet von sich aus eine Webadresse, daher lässt sie sich nicht weglassen. Übernimm die Änderungen noch einmal und behalte die Adresse, oder ändere das Widget.",
  },

  fields: {
    anchor: "Anker",
    name: "Dashboard-Name",
    language: "Sprache",
    timeFormat: "Zeitformat",
    hours24: "24 Stunden",
    hours12: "12 Stunden",
    timeFormatHelp:
      "Bis du dich entscheidest, verwendet jedes Widget seine eigene Einstellung.",
    resolution: "Auflösung",
    width: "Breite",
    height: "Höhe",
    palette: "Palette",
    background: "Hintergrund",
    advanced: "Erweiterte Display-Optionen",
    padding: "Äußerer Rand",
    mediaAsDesigned: "Bild der Media Source wie im Editor",
    mediaAsDesignedHelp: (rotation: number): string =>
      rotation === 0
        ? "Das Bild der Media Source ist in beiden Fällen gleich: Dieses Dashboard ist nicht gedreht."
        : [
            "Das Bild der Media Source behält die Ausrichtung aus dem Editor,",
            "passend für eine Vorschau oder eine Karte. Es ist nicht für das Display gedreht;",
            `um es mit opendisplay.upload_image zu zeigen, setze rotation auf ${rotation}.`,
            "Ausgeschaltet wird das Bild für das Display gedreht.",
            "Was der Editor an ein Gerät sendet, ist immer für dieses gedreht.",
          ].join(" "),
    snapSize: "Rasterschritt",
    pictureWidth: "Bildbreite",
    pictureHeight: "Bildhöhe",
    innerPadding: "Innerer Rand",
    boxWidth: "Feldbreite",
    boxHeight: "Feldhöhe",
    largestSize: "Größte Schrift",
    smallestSize: "Kleinste Schrift",
  },

  customDisplay: { manufacturer: "Eigenes", name: "Eigenes Display" },

  anchors: {
    lt: "Oben links",
    mt: "Oben Mitte",
    rt: "Oben rechts",
    lm: "Mitte links",
    mm: "Mitte",
    rm: "Mitte rechts",
    lb: "Unten links",
    mb: "Unten Mitte",
    rb: "Unten rechts",
  },

  iconPicker: {
    noMatch: "Keine Symbole gefunden",
    search: "Symbole suchen…",
    none: "Keine Symbole gefunden",
    add: "Symbol hinzufügen",
    remove: "Symbol entfernen",
    left: "Nach links",
    right: "Nach rechts",
    empty: "Kein Symbol",
  },

  pointsField: {
    x: "X",
    y: "Y",
    add: "Punkt hinzufügen",
    remove: (number: number): string => `Punkt ${number} entfernen`,
  },

  fontField: {
    choose: "Schriftart wählen",
    loading: "Schriftarten werden geladen …",
    missing: (name: string): string => `${name} (nicht installiert)`,
  },

  settings: {
    title: "Einstellungen",
    subtitle:
      "Displays, Schriftarten, Widgets und ein Blick auf deine Dashboards",
    open: "Einstellungen öffnen",
    back: "Zurück zu den Dashboards",
    sections: "Bereiche der Einstellungen",
    tabs: {
      overview: "Übersicht",
      displays: "Displays",
      fonts: "Schriftarten",
      widgets: "Widgets",
    },
    about: {
      overview: "Ein Blick auf das, was Sie bisher gebaut haben.",
      displays:
        "Deine Displays und das Dashboard, das Studio auf jedem aktuell hält. Studio sendet es erneut, wenn sich darin etwas ändert. Die meisten Änderungen hier werden sofort gespeichert. Wo es einen Knopf „Speichern“ gibt, drücke ihn.",
      fonts:
        "Schriftarten bestimmen, wie jeder Text gezeichnet wird. Installieren Sie eine Schriftart einmal und wählen Sie sie dann im Feld Schriftart eines Elements oder Widgets.",
      widgets:
        "Widgets lesen deine Entitäten, Kalender und Vorhersagen und zeichnen sie für dich. Mit einem Paket kommen weitere dazu.",
    },
    abilities: {
      install: "Installieren",
      preview: "Vorschau",
      remove: "Entfernen",
      reload: "Neu laden",
      add: "Pakete hinzufügen",
    },
    overview: {
      dashboards: "Dashboards",
      elements: "Platzierte Elemente",
      widgetsInstalled: "Installierte Widgets",
      fontsInstalled: "Installierte Schriftarten",
      mostUsed: "Widgets in Ihren Dashboards",
      noneUsed: "Noch kein Widget liegt auf einem Dashboard.",
      assistantsOn: "KI-Assistenten: an",
      assistantsOff: "KI-Assistenten: aus",
      changeAssistants: "In Home Assistant ändern",
    },
    fonts: {
      install: "Schriftart installieren",
      installing: "Wird installiert …",
      dropHint: "Dateien .ttf oder .otf hier ablegen",
      limit: (size: string): string => `Bis zu ${size} je Datei`,
      bundled: "Gehört zu OpenDisplay",
      unused: "Nicht verwendet",
      usedIn: (count: number): string =>
        `In ${count} ${count === 1 ? "Dashboard" : "Dashboards"} verwendet`,
      noPreview: "Keine Vorschau",
      list: "Installierte Schriftarten",
      remove: (name: string): string => `${name} entfernen`,
      removeTitle: (name: string): string => `${name} entfernen?`,
      removeUnusedBody:
        "Die Schriftdatei wird gelöscht. Sie können sie jederzeit erneut installieren.",
      removeUsedBody: (count: number, names: string): string =>
        `Sie wird in ${count} ${count === 1 ? "Dashboard" : "Dashboards"} verwendet: ${names}. Deren Text wird mit der Standardschrift gezeichnet, bis Sie sie erneut installieren.`,
      removeAction: "Schriftart entfernen",
      eyebrow: "Schriftarten",
      installFailed: "Die Schriftart konnte nicht installiert werden",
      removeFailed: "Die Schriftart konnte nicht entfernt werden",
      loadFailed: "Die Schriftarten konnten nicht geladen werden",
      notFontFile: (name: string): string =>
        `${name} ist keine .ttf- oder .otf-Datei`,
      errors: {
        invalid_font:
          "Diese Datei ist keine Schriftart, die der Renderer lesen kann",
        unsupported_type:
          "Nur .ttf- und .otf-Dateien können installiert werden",
        invalid_size:
          "Eine Schriftdatei darf nicht leer und nicht größer als 2 MB sein",
        invalid_name:
          "Dieser Dateiname kann für eine Schriftart nicht verwendet werden",
        font_exists: "Eine Schriftart mit diesem Namen ist bereits installiert",
        reserved_name: "Dieser Name gehört zu einer Schriftart von OpenDisplay",
        font_in_use: "Dashboards verwenden diese Schriftart noch",
        bundled_font:
          "Eine Schriftart von OpenDisplay kann nicht entfernt werden",
        not_found: "Diese Schriftart ist nicht installiert",
      },
    },
    widgets: {
      upload: "Paket hinzufügen",
      noPreview: "Noch kein Bild",
      reload: "Widgets neu laden",
      builtin: "Eingebaut",
      custom: "Eigenes",
      fromIntegration: (integration: string): string => `Von ${integration}`,
      version: (version: string): string => `Version ${version}`,
      defaultSize: "Standardgröße",
      errors: "Pakete, die nicht geladen wurden",
      list: "Installierte Widgets",
      packages: {
        eyebrow: "Widgets",
        dropHint: "Ein Paket hier ablegen, eine .zip-Datei",
        limit: (size: string): string => `Bis zu ${size}`,
        reading: "Wird gelesen …",
        busy: "Bitte warten …",
        notZip: (name: string): string => `„${name}“ ist keine .zip-Datei.`,
        onlyOne: "Füge immer nur ein Paket auf einmal hinzu.",
        unreadable:
          "Die Datei konnte nicht gelesen werden. Wähle sie noch einmal aus.",
        author: (name: string): string => `Autor: ${name}`,
        authorAsSaid: "laut der Datei",
        noAuthor: "Autor nicht angegeben",
        authorBefore: (name: string): string => `Autor bisher: ${name}`,
        noAuthorBefore: "Autor bisher: nicht angegeben",
        installed: (version: string): string => `Installiert: ${version}`,
        unknownVersion: "unbekannt",
        isNew: (version: string): string => `Neu: ${version}`,
        usedIn: (count: number, names: string): string =>
          `In ${count} ${count === 1 ? "Dashboard" : "Dashboards"} verwendet: ${names}`,
        trust: "Installiere nur Pakete von Leuten, denen du vertraust.",
        trustBody:
          "Ein Paket ist ein Programm. Es läuft in Home Assistant und kann dort alles lesen und ändern, auch Passwörter und Geräte. OpenDisplay Studio kann nicht prüfen, was es tut.",
        installTitle: (name: string): string => `„${name}“ installieren?`,
        install: "Installieren",
        updateTitle: (name: string): string => `„${name}“ aktualisieren?`,
        update: "Aktualisieren",
        olderTitle: (name: string): string =>
          `Ältere Version von „${name}“ installieren?`,
        installOlder: "Ältere Version installieren",
        olderNote: (version: string): string =>
          `Diese Version ist älter als die installierte ${version}. Einstellungen aus ` +
          "der neueren funktionieren vielleicht nicht.",
        replaceTitle: (name: string): string => `„${name}“ ersetzen?`,
        replace: "Ersetzen",
        sameNote:
          "Die Versionsnummer ist dieselbe wie beim installierten Paket, aber die Dateien sind andere.",
        unknownNote:
          "Studio kann nicht lesen, welche Version installiert ist. Sie wird als Ganzes ersetzt.",
        identicalTitle: (name: string): string =>
          `„${name}“ ist schon installiert`,
        identicalNote:
          "Das installierte Paket hat genau diese Dateien. Fehlt das Widget in der Bibliothek, wähle „Widgets neu laden“.",
        checkoutTitle: (name: string): string =>
          `„${name}“ kann hier nicht ersetzt werden`,
        checkoutNote: (path: string): string =>
          "Der installierte Ordner ist ein Git-Checkout, dessen Verlauf verloren ginge. " +
          `Verschiebe den Ordner ${path} von Hand an einen anderen Ort und füge das ` +
          "Paket dann noch einmal hinzu.",
        againNote:
          "Was installiert ist, hat sich inzwischen geändert, zum Beispiel in einem anderen Fenster. Bitte sieh noch einmal nach.",
        breaksTitle: (name: string): string =>
          `„${name}“ trotzdem installieren?`,
        breaksBody:
          "Was hier steht, lässt sich mit dieser Version nicht verwenden. Nichts davon geht verloren: Mit der jetzigen Version funktioniert es wieder.",
        breaksWithNewBody:
          "Was hier steht, lässt sich mit diesem Paket nicht verwenden. Nichts davon geht verloren: Es funktioniert wieder, wenn du das Paket entfernst.",
        installAnyway: "Trotzdem installieren",
        removeLabel: (name: string): string => `${name} entfernen`,
        removeTitle: (name: string): string => `„${name}“ entfernen?`,
        removeBody:
          "Der Ordner des Pakets wird in Home Assistant gelöscht. Behalte die .zip-Datei, falls du es zurückhaben möchtest. Wird das Paket noch verwendet, fragt Studio noch einmal nach.",
        remove: "Entfernen",
        inUseTitle: (name: string): string => `„${name}“ trotzdem entfernen?`,
        inUseBody:
          "Was hier steht, verwendet es noch. Dashboards und Vorlagen behalten seine Einstellungen und zeigen einen Platzhalter, bis du das Paket wieder hinzufügst.",
        inUseTakenOver: (integration: string): string =>
          `Die Integration „${integration}“ bringt ein Widget mit derselben ID mit, das ` +
          "seinen Platz einnimmt. Was hier steht, funktioniert damit nicht. Dashboards und Vorlagen behalten ihre " +
          "Einstellungen, aber du kannst das Paket nicht wieder hinzufügen, solange die Integration aktiv ist.",
        inUseBlocked: (integration: string): string =>
          `Die Integration „${integration}“ bringt ein Widget mit derselben ID mit, das aber ` +
          "nicht geladen wurde. Was hier steht, funktioniert dann nicht mehr. Dashboards und Vorlagen behalten ihre " +
          "Einstellungen, aber du kannst das Paket nicht wieder hinzufügen, solange die Integration aktiv ist.",
        removeAnyway: "Trotzdem entfernen",
        losses: {
          dashboards: "Dashboards",
          templates: "Vorlagen",
          widgets: "Andere Widgets, die dieses Paket brauchen",
        },
        installing: (name: string): string => `„${name}“ wird installiert …`,
        removing: (name: string): string => `„${name}“ wird entfernt …`,
        workingBody:
          "Das kann bis zu anderthalb Minuten dauern. Du kannst dieses Fenster schließen: Die Arbeit geht weiter, und Studio sagt dir, wenn sie fertig ist.",
        isInstalled: (name: string): string => `„${name}“ ist installiert.`,
        inLibrary: "Du findest es in der Bibliothek.",
        isUpdated: (name: string, version: string): string =>
          `„${name}“ ist auf Version ${version} aktualisiert.`,
        isOtherVersion: (name: string, version: string): string =>
          `„${name}“ ist in Version ${version} installiert.`,
        isRemoved: (name: string): string => `„${name}“ ist entfernt.`,
        takenOver: (integration: string): string =>
          `Das Widget der Integration „${integration}“ nimmt jetzt seinen Platz ein.`,
        successorHangs: (integration: string): string =>
          `Die Integration „${integration}“ bringt ein Widget mit derselben ID mit, das ` +
          "seinen Platz einnehmen würde, aber es wurde nicht fertig geladen. Deaktiviere die Integration und entferne dann das Paket.",
        removalNotChecked:
          "Studio konnte nicht rechtzeitig feststellen, was dann nicht mehr funktioniert. Starte Home Assistant neu und versuche es noch einmal.",
        brokenNow: "Dashboards, die jetzt nicht angezeigt werden können",
        failedNow: "Pakete, die nicht mehr geladen werden",
        installedNotLoaded: (name: string): string =>
          `„${name}“ ist installiert, wurde aber nicht geladen.`,
        removedNotLoaded: (name: string): string =>
          `„${name}“ ist entfernt, aber die Widgets wurden nicht neu geladen.`,
        hangs: (folder: string, seconds: string, path: string): string =>
          `Das Paket „${folder}“ war nach ${seconds} Sekunden nicht fertig geladen. ` +
          "Deshalb werden noch die Widgets von vorher verwendet. Repariere oder lösche " +
          `den Ordner ${path} von Hand und wähle dann „Widgets neu laden“.`,
        tooBusy: (seconds: string): string =>
          "Home Assistant war zu beschäftigt oder der Datenträger zu langsam, um sie " +
          `innerhalb von ${seconds} Sekunden zu laden. Deshalb werden noch die Widgets ` +
          "von vorher verwendet. Wähle „Widgets neu laden“, um es noch einmal zu " +
          "versuchen, oder starte Home Assistant neu, wenn das nicht hilft.",
        oldStillUsed:
          "Es werden noch die Widgets von vorher verwendet. Wähle „Widgets neu laden“, um es noch einmal zu versuchen.",
        failsInPlace:
          "Du kannst es in der Liste der Widgets entfernen oder eine reparierte Version hinzufügen.",
        maybeInstalled: (name: string): string =>
          `Studio weiß nicht, ob „${name}“ installiert wurde.`,
        maybeRemoved: (name: string): string =>
          `Studio weiß nicht, ob „${name}“ entfernt wurde.`,
        connectionLost:
          "Die Verbindung zu Home Assistant ist abgebrochen. Die Arbeit geht dort weiter, außer Home Assistant wurde beendet, und die Liste der Widgets ändert sich, wenn sie fertig ist.",
        lookAgain: "Wähle „Widgets neu laden“, um zu sehen, was jetzt da ist.",
        notAdded: (name: string): string =>
          `„${name}“ kann nicht installiert werden.`,
        notInstalled: (name: string): string =>
          `„${name}“ wurde nicht installiert. Nichts hat sich geändert.`,
        notRemoved: (name: string): string =>
          `„${name}“ wurde nicht entfernt. Nichts hat sich geändert.`,
        waitsForAnswer: (name: string): string =>
          `Studio hat eine Frage zu „${name}“. Du findest sie in den Einstellungen unter Widgets.`,
        reason: "Grund (auf Englisch):",
        noAnswer:
          "Home Assistant hat nicht geantwortet. Versuche es noch einmal.",
        comesWith: (integration: string): string =>
          `Sein Widget gehört zur Integration „${integration}“ und wird mit ihr aktualisiert.`,
        errors: {
          invalid_package:
            "Die Datei ist kein Paket, das Studio verwenden kann. Der Autor kann es reparieren.",
          package_too_large:
            "Ein Paket darf als .zip-Datei bis zu 2 MB haben und entpackt bis zu 8 MB und 200 Dateien.",
          several_packages:
            "Die Datei enthält mehrere Pakete. Füge immer nur ein Paket auf einmal hinzu.",
          needs_newer_studio:
            "Es braucht eine neuere Version von OpenDisplay Studio. Aktualisiere zuerst Studio.",
          reserved_id:
            "Seine ID gehört zu einem Widget von OpenDisplay Studio. Der Autor muss eine andere ID wählen.",
          changed_upload:
            "Die Datei ist nicht die, die du bestätigt hast. Wähle sie noch einmal aus.",
          is_checkout:
            "Der installierte Ordner ist ein Git-Checkout, dessen Verlauf verloren ginge. Verschiebe ihn von Hand aus dem Ordner der Widgets.",
          load_failed:
            "Es konnte nicht geladen werden. Der Autor kann es reparieren.",
          not_found:
            "Dieses Paket gibt es nicht mehr. Wähle „Widgets neu laden“, um zu sehen, was da ist.",
          write_failed:
            "Home Assistant konnte seine Dateien nicht schreiben. Vielleicht ist der Speicher voll, oder ein Recht fehlt.",
        },
      },
    },
  },

  shortcuts: {
    eyebrow: "Hilfe",
    title: "Tastenkürzel",
    open: "Tastenkürzel",
    groups: {
      edit: "Bearbeiten",
      arrange: "Anordnen",
      group: "Gruppen",
      view: "Ansicht",
      history: "Verlauf",
    },
  },

  dashboardStatus: {
    draft: "Entwurf",
    ready: "Bereit",
  },

  rangesField: {
    from: "Ab",
    color: "Farbe",
    add: "Bereich hinzufügen",
    remove: (number: number): string => `Bereich ${number} entfernen`,
    hint: "Jeder Bereich dauert bis zum Beginn des nächsten. Der erste beginnt beim niedrigsten Wert.",
  },

  seriesField: {
    entity: "Entität",
    settings: "Linieneinstellungen",
    add: "Reihe hinzufügen",
    remove: (number: number): string => `Reihe ${number} entfernen`,
  },

  entityRules: {
    startColor: "Mit einer Entität ändern",
    startVisible: "Nur anzeigen, wenn …",
    normalColor: "Passt keine Regel, gilt diese Farbe.",
    visible: (entity: string): string =>
      `Nur bei manchen Zuständen von ${entity} sichtbar`,
    comparison: "Vergleich",
    comparisons: {
      above: "ist über",
      below: "ist unter",
      equal: "ist",
      not_equal: "ist nicht",
    },
    value: "Wert",
    ruleColor: "Farbe der Regel",
    rule: (number: number): string => `Regel ${number}`,
    add: "Regel hinzufügen",
    removeRule: (number: number): string => `Regel ${number} entfernen`,
    order: "Die erste Regel, die passt, gilt.",
    unfinished: "Die Regel gilt, sobald du einen Wert gesetzt hast.",
    replacing: "Bis du einen Wert setzt, gilt die Regel von vorher.",
    emptyState: "Ohne Wert steht sie für einen leeren Zustand.",
    remove: "Regeln entfernen",
    named: (action: string, field: string): string => `${action}: ${field}`,
  },

  entityValue: {
    show: "Entität anzeigen",
    writeText: "Stattdessen Text schreiben",
    entity: "Entität",
    decimals: "Nachkommastellen",
    unit: "Einheit",
    asReported: "Wie gemeldet",
    noUnit: "Keine",
    own: "Eigene",
    ownUnit: "Eigene Einheit",
    before: "Davor",
    after: "Danach",
    spacesHelp:
      "Leerzeichen zählen. Für „Küche: 21,5“ nach „Küche:“ ein Leerzeichen eingeben.",
  },

  importDialog: {
    eyebrow: "Import",
    heading: "Dashboard importieren",
    replaces:
      "Der Import ersetzt die Elemente dieses Dashboards. Er übernimmt auch Sprache und Zeitformat aus der Datei. Fehlende Einstellungen bleiben unverändert. Name, Status und Anzeigeeinstellungen bleiben.",
    replacesBasic:
      "Der Import ersetzt das Raster und alle Widgets dieses Dashboards. Er übernimmt auch Sprache und Zeitformat aus der Datei. Fehlende Einstellungen bleiben unverändert. Name, Status und Anzeigeeinstellungen bleiben.",
    gridLost: {
      title: "Das Raster lässt sich nicht wiederherstellen",
      help: "Die Datei stammt aus einer älteren Version von Studio, die das Raster eines einfachen Dashboards nicht gespeichert hat. Der Import erstellt ein erweitertes Dashboard, in dem jedes Widget an seinem Platz ist.",
    },
    missingWidgets: {
      title: "Nicht installierte Widgets",
      help: "Sie bleiben im Dashboard und zeigen einen Platzhalter, bis du sie installierst.",
    },
    missingFonts: {
      title: "Nicht installierte Schriften",
      help: "Text in diesen Schriften wird in einer anderen Schrift gezeichnet, bis du sie in den Einstellungen hinzufügst.",
    },
    entities: {
      heading: "Wähle deine Entitäten",
      nothingToChoose: "Prüfe die Entitäten",
      help: "Die Datei enthält die Entitäten der Person, die sie erstellt hat. Wähle stattdessen deine. Ein leeres Feld behält die Entität der Datei, und du kannst sie später ändern.",
      slotsHelp:
        "Das braucht das Dashboard aus deinem Zuhause. Was du leer lässt, bleibt leer, und du kannst es später ausfüllen.",
      yours: "Deine Entität",
      missing: "Diese Entität gibt es in deinem Home Assistant nicht.",
      exists: (name: string): string => `Diese hast du auch: ${name}`,
      usedBy: (names: string): string => `Verwendet von: ${names}`,
      upTo: (count: number): string => `Du kannst bis zu ${count} auswählen.`,
      nothingFits:
        "Du hast keine Entität, die zu allem passt, was diese verwendet. Es bleibt, wie es ist.",
      templatesTitle: "Vorlagen",
      templatesHelp:
        "Auch diese Vorlagen verwenden Entitäten. Wählst du oben eine andere, wird sie auch hier ersetzt.",
      inTemplate: (names: string): string => `Entitäten darin: ${names}`,
      unclear:
        "Prüfe diese Vorlage nach dem Import selbst. Sie verwendet vielleicht Entitäten, Geräte oder Bereiche so, dass Studio sie nicht ändern kann. Dieser Teil bleibt unverändert.",
      unknownFilter:
        "Studio kennt einen der Filter nicht, die sagen, was hier passt, und kann dir daher nichts anbieten. Es bleibt, wie es ist. Prüfe es nach dem Import selbst.",
      unclearWidgets: (names: string): string =>
        "Prüfe diese Widgets nach dem Import selbst. Sie verwenden etwas anderes aus einem Zuhause, " +
        `etwa ein Gerät oder einen Bereich, und behalten, was in der Datei steht: ${names}`,
      tooMany:
        "Es sind zu viele Entitäten oder Vorlagen, um dich nach jeder zu fragen. Der Inhalt der Datei behält seine Entitäten. Prüfe ihn nach dem Import selbst.",
      notInstalled: (names: string): string =>
        "Diese Widgets sind nicht installiert, daher weiß Studio nicht, welche Entitäten sie verwenden. " +
        `Sie behalten, was in der Datei steht: ${names}`,
      next: "Weiter",
      back: "Zurück",
      skip: "Überspringen",
    },
    webAddresses: {
      title: "Bilder aus dem Internet",
      help: "Das Dashboard kann diese Adressen jedes Mal laden, wenn es gezeichnet wird. Ihre Server sehen das und auch die Internetadresse deines Zuhauses. Zu jeder steht der Server, der Studio an einen anderen weiterleiten kann. Eine Adresse mit media-source:// gehört zu einer Integration deines Home Assistant, die das Internet nutzen kann. Lass jede Adresse weg, der du nicht vertraust. Bevor du bestätigst, wird nichts geladen.",
      usedBy: (names: string): string => `Verwendet von: ${names}`,
      template:
        "Das ist eine Vorlage. Sie kann Werte aus deinem Home Assistant an den Server senden.",
      shortened: (count: number): string =>
        `Der Text ist noch ${count} Zeichen länger.`,
      leaveOut: "Weglassen:",
      serverUnknown: "Server nicht bekannt",
      otherServerUnknown: "Vielleicht ein weiterer Server, nicht bekannt",
      leaveAllOut: "Alle weglassen",
      keepAll: "Alle behalten",
      imagesLeftOut: (names: string): string =>
        `Diese Bilder fehlen dann im Dashboard: ${names}`,
      optionsLeftOut: (names: string): string =>
        `Diese Widgets bleiben, ohne die Einstellung mit der Adresse: ${names}`,
    },
    adjusted:
      "Die Datei wurde für eine größere Anzeige erstellt, daher wurden einige Elemente verkleinert oder näher gerückt. Verschiebe sie nach dem Import, wohin du möchtest.",
    confirm: "Importieren",
  },

  imagePicker: {
    address: "Adresse oder Pfad",
    media: "Aus Medien wählen",
    entity: "Kamera- oder Bild-Entität",
    hint: "Eine Datei des Medienbrowsers (lokale Medien, Image upload und andere Quellen, die eine Datei auf diesem Server sind), eine Kamera- oder Bild-Entität oder eine Webadresse. Streams und Online-Dienste lassen sich nicht zeichnen.",
    unsupported:
      "Keine Webadresse, Kamera- oder Bild-Entität, keine Medienquelle und keine Datei aus /local oder /media.",
    empty: "Kein Bild",
  },

  mediaFolder: {
    shows: (folder) => `Gewählter Ordner: „${folder}“`,
    ownMedia: "Wähle ein Bild aus den eigenen Medien von Home Assistant.",
  },

  photoPart: {
    choose: "Sichtbaren Teil wählen",
    help: "Der helle Teil bleibt, der Rest wird abgeschnitten. Zieh irgendwo auf dem Foto, um ihn zu bewegen, oder nimm die Pfeiltasten.",
    fits: "Das ganze Foto passt in seinen Rahmen. Es wird nichts abgeschnitten, also gibt es nichts zu wählen.",
    changing: (entity) =>
      `Das ist das Bild, das „${entity}“ jetzt hat. In jedem späteren bleibt dieselbe Stelle.`,
    frame: "Sichtbarer Teil",
    place: (across, down) =>
      `${across} % von links nach rechts, ${down} % von oben nach unten`,
    across: (across) => `${across} % von links nach rechts`,
    down: (down) => `${down} % von oben nach unten`,
    loading: "Das Foto wird geladen…",
    failed: (reason) => `Das Foto lässt sich nicht laden: ${reason}`,
    noAnswer: "Home Assistant antwortet nicht",
    tryAgain: "Erneut versuchen",
    center: "Zur Mitte",
    use: "Diesen Teil verwenden",
    locked:
      "Das Element ist gesperrt. Entsperre es, um den sichtbaren Teil zu wählen.",
    fromTemplate: (field) =>
      `Eine Vorlage bestimmt „${field}“. Entferne sie, um den sichtbaren Teil zu wählen.`,
    partFromTemplate:
      "Eine Vorlage bestimmt, welcher Teil sichtbar ist. Entferne sie im Tab YAML, um ihn hier zu wählen.",
    noFrame:
      "Die Größe des Elements ist nicht bekannt: Es ist ausgeblendet, hat keinen Platz oder ist noch nicht gezeichnet.",
    changed:
      "Das Foto oder sein Element wurde inzwischen geändert, deshalb wurde kein Teil gewählt.",
  },
  keptPicture: {
    keep: "Im Dashboard behalten",
    help: "Speichert das jetzige Bild mit dem Dashboard, gerade groß genug für seinen Rahmen.",
    loading: "Das Bild wird geladen…",
    place: "Im Dashboard",
    size: (size, left) => `Im Dashboard, ${size} KB. Noch ${left} KB frei.`,
    locked:
      "Das Element ist gesperrt. Entsperre es, um sein Bild im Dashboard zu behalten.",
    fromTemplate: (field) =>
      `Eine Vorlage bestimmt „${field}“. Entferne sie, um das Bild im Dashboard zu behalten.`,
    crop: "„Crop“ zeigt vom kleineren Bild einen anderen Teil. Nimm „Cover“, um es zu behalten.",
    tooLarge: (left) =>
      `Das Bild passt nicht ins Dashboard, das noch ${left} KB für Bilder frei hat. Mach ` +
      "sein Element kleiner oder entferne ein anderes Bild, das im Dashboard ist.",
    changed:
      "Das Bild wurde nicht behalten: Inzwischen wurde etwas geändert oder geöffnet. " +
      "Versuche es noch einmal.",
  },
  svgDrawing: {
    title: "SVG-Zeichnung",
    description: "Ein Logo oder Symbol, das du als Text einfügst.",
    help: "Füge den Text einer SVG-Zeichnung ein oder wähle ihre Datei. Studio prüft sie, bevor du sie hinzufügst.",
    text: "Text der Zeichnung",
    choose: "Datei wählen",
    check: "Prüfen",
    checking: "Wird geprüft…",
    picture: "Die Zeichnung, wie sie gezeigt wird",
    leftOut: "Nicht alles kann gezeigt werden",
    add: "Zum Dashboard hinzufügen",
    noRoom: (left) =>
      `Die Zeichnung passt nicht ins Dashboard, das noch ${left} KB für Bilder frei hat. ` +
      "Entferne ein anderes Bild, das im Dashboard ist, oder vereinfache die Zeichnung.",
    full: (limit) =>
      `Das Dashboard hat schon ${limit} Elemente, mehr sind nicht möglich. Lösche zuerst eines.`,
    failed: (reason) => `Die Zeichnung lässt sich nicht prüfen: ${reason}`,
    reasons: {
      too_long: "Die Zeichnung ist zu lang. Sie kann höchstens 100 KB haben.",
      broken:
        "Der Text ist beschädigt oder unvollständig. Kopiere alles von „<svg“ bis „</svg>“.",
      not_svg: "Das ist keine SVG-Zeichnung. Ihr Text beginnt mit „<svg“.",
      own_entities:
        "Die Zeichnung verwendet eigene Abkürzungen, die gefährlich sein können. Speichere sie " +
        "in Illustrator noch einmal ohne „Illustrator-Bearbeitungsfunktionen beibehalten“.",
      too_deep:
        "Etwas in der Zeichnung wiederholt sich selbst, oder zu viele Gruppen liegen " +
        "ineinander. Löse einige davon in deinem Zeichenprogramm auf.",
      too_many_shapes:
        "Die Zeichnung hat zu viele Formen. Möglich sind 2.000, und wiederholte zählen jedes Mal.",
      too_many_effects:
        "Die Zeichnung hat zu viele Effekte: Filter, Masken, Muster, Beschneidungspfade und " +
        "Markierungen. Möglich sind zusammen 50.",
      no_size:
        "Die Zeichnung braucht eine „viewBox“ oder eine Breite und eine Höhe. " +
        "Ihre Seiten können 0,001 bis 1.000.000 lang sein, und keine mehr als 1.000-mal so lang wie die andere.",
      nothing_to_draw:
        "Es bleibt nichts zu zeichnen. Studio zeichnet keinen Text: Wandle ihn in deinem Zeichenprogramm in Pfade um.",
      unavailable: "Dieses Home Assistant kann kein SVG zeichnen.",
      too_slow:
        "Das Zeichnen dauert zu lange. Vereinfache die Zeichnung und nimm weniger Effekte.",
      failed: "Diese Zeichnung lässt sich nicht zeichnen. Vereinfache sie.",
      no_text: "Diese Datei lässt sich nicht als SVG-Zeichnung lesen.",
    },
    ignored: {
      text: "Text fehlt. Wandle ihn in deinem Zeichenprogramm in Pfade um, um ihn zu behalten.",
      pictures: "Fotos und andere Bilder in der Zeichnung fehlen.",
      animation: "Animationen fehlen. Die Zeichnung steht still.",
      scripts: "Skripte und Teile von Webseiten fehlen.",
      links: "Links zu etwas außerhalb der Zeichnung fehlen.",
      rules: "Einige Stilregeln fehlen, etwa die für den Dunkelmodus.",
      other: "Einige Teile, die Studio nicht kennt, fehlen.",
    },
  },
  photo: {
    upload: "Foto hochladen",
    uploading: "Das Foto wird hochgeladen",
    uploadingFile: (name) => `Wird hochgeladen: „${name}“`,
    saved: (place) =>
      `Foto gespeichert. In Home Assistant findest du es unter Medien → ${place}.`,
    savedOnly: (name, place) =>
      `„${name}“ wird nicht verwendet, weil das Dashboard inzwischen geändert wurde. Es ` +
      `ist unter Medien → ${place} gespeichert, du kannst es also noch mit „Aus Medien ` +
      "wählen“ nehmen.",
    onlyFirst: "Von mehreren Dateien wird nur die erste hochgeladen.",
    stopped:
      "Das Hochladen wurde abgebrochen. Das Dashboard bleibt, wie es ist.",
    busy: (name) =>
      `„${name}“ ist noch unterwegs. Warte, bis es da ist, oder brich es ab.`,
    locked: (name) =>
      `„${name}“ ist gesperrt. Entsperre es, um ihm ein anderes Bild zu geben.`,
    template: (name) =>
      `Eine Vorlage wählt das Bild von „${name}“. Entferne die Vorlage in den ` +
      "Eigenschaften, um ihm ein Foto zu geben.",
    notInBasic:
      "Ein einfaches Dashboard zeigt nur Inklets. Für ein Foto brauchst du ein erweitertes: „Als ‚Erweitert‘ kopieren“ in der Liste der Dashboards macht eines aus diesem.",
    problems: {
      tooLarge: (name) =>
        `„${name}“ ist zu groß. Ein Foto darf höchstens 16 MB haben. Verkleinere es und ` +
        "versuche es noch einmal.",
      heic: (name) =>
        `Studio kann die Art von Foto nicht lesen, die „${name}“ hat (HEIC). Speichere ` +
        "es als JPEG und versuche es noch einmal.",
      notAPhoto: (name) =>
        `„${name}“ ist kein Foto, das Studio zeigen kann. Nimm eine Datei in JPEG, PNG, ` +
        "WebP, GIF oder BMP.",
      damaged: (name) =>
        `„${name}“ lässt sich nicht öffnen. Vielleicht ist die Datei beschädigt oder ` +
        "unvollständig. Versuche es mit einer anderen.",
      unreadable: (name) =>
        `„${name}“ lässt sich nicht lesen. Ein Ordner kann nicht hochgeladen werden, nur ein Foto.`,
    },
    noMediaFolder:
      "Home Assistant findet einen Medienordner nicht, deshalb kann das Foto nicht gespeichert werden. Prüfe, ob es jeden Ordner gibt, der in der Datei configuration.yaml unter „media_dirs“ steht. Ohne diesen Eintrag ist es bei Home Assistant OS der Ordner /media.",
    notAllowed:
      "Home Assistant hat das Foto nicht angenommen. Melde dich neu an, oder frage einen Administrator: Nur Administratoren dürfen hochladen.",
    noRoom: (limit) =>
      `Das Dashboard hat schon ${limit} Elemente, mehr sind nicht möglich. Lösche eines, ` +
      "oder lass das Foto auf einem Bild los.",
    tooLargeForServer:
      "Das Foto ist zu groß für den Weg zu Home Assistant, etwa für einen Proxy. Verkleinere es, oder lade es zu Hause hoch.",
    notStored:
      "Home Assistant konnte das Foto nicht speichern. Vielleicht ist der Speicher voll, oder der Medienordner ist schreibgeschützt. Mehr steht im Protokoll von Home Assistant.",
    refused: (status) =>
      `Home Assistant hat das Foto nicht angenommen (Fehler ${status}). Mehr steht in ` +
      "seinem Protokoll.",
    offline: (name) =>
      `„${name}“ konnte nicht hochgeladen werden. Prüfe die Verbindung zu Home Assistant ` +
      "und versuche es noch einmal.",
  },

  colors: {
    clear: "Farbe entfernen",
    none: "Keine",
    accent: "Akzent",
    custom: "Eigene Farbe…",
    customField: "Eigene Farbe",
    lacking: (color: string): string =>
      `${color} (keine Farbe dieses Displays)`,
    madeOfDots: "Aus Punkten",
    gray: (level: number): string => `Grau ${level}`,
    keep: (color: string): string => `${color} behalten`,
    replacementFor: (color: string): string => `Ersatz für ${color}`,
    names: {
      black: "Schwarz",
      white: "Weiß",
      red: "Rot",
      yellow: "Gelb",
      blue: "Blau",
      green: "Grün",
      orange: "Orange",
      light_gray: "Hellgrau",
      gray: "Grau",
      dark_gray: "Dunkelgrau",
      light_red: "Rosa",
      dark_red: "Dunkelrot",
      light_yellow: "Hellgelb",
      dark_yellow: "Dunkelgelb",
      light_green: "Hellgrün",
      dark_green: "Dunkelgrün",
      light_blue: "Hellblau",
      dark_blue: "Dunkelblau",
      light_orange: "Hellorange",
      dark_orange: "Dunkelorange",
    },
  },

  palettes: {
    bw: "Schwarz / Weiß",
    bwr: "Schwarz / Weiß / Rot",
    bwy: "Schwarz / Weiß / Gelb",
    bwry: "Schwarz / Weiß / Rot / Gelb",
    spectra6: "Spectra 6 · Schwarz / Weiß / Rot / Gelb / Blau / Grün",
    seven_color: "Sieben Farben · Spectra 6 und Orange",
    grayscale4: "Graustufen · 4 Stufen",
    grayscale16: "Graustufen · 16 Stufen",
  },

  /** Splitting a region of a basic dashboard in two. */
  split: {
    selectFirst: "Wähle einen Bereich aus, um ihn in zwei zu teilen.",
    title: (letter: string): string => `Bereich ${letter} in zwei teilen`,
    tooNarrow: (letter: string, pixels: number, needed: number): string =>
      `Bereich ${letter} ist ${pixels} px breit. Nebeneinander braucht ${needed} px.`,
    tooLow: (letter: string, pixels: number, needed: number): string =>
      `Bereich ${letter} ist ${pixels} px hoch. Übereinander braucht ${needed} px.`,
    gridTooLarge:
      "Das Raster ist größer als das Display. Um einen Bereich zu teilen, verwende weniger Spalten oder Zeilen oder einen kleineren Abstand oder äußeren Rand.",
    tooManySplits:
      "Es gibt so viele geteilte Bereiche, wie Studio speichern kann.",
  },
  basic: {
    modeTitle: "Editor",
    basic: "Einfach",
    basicHint: "Ein Raster aus Bereichen, in jedem ein Widget.",
    advanced: "Erweitert",
    advancedHint: "Jedes Element frei platzieren.",
    badgeBasic: "Einfach",
    badgeAdvanced: "Erweitert",
    stepsLabel: "Schritte des Editors",
    stepLayout: "Layout",
    stepWidgets: "Widgets",
    widgetsHeading: "Widgets",
    layoutTitle: "Layout",
    layoutHeading: "Bereiche",
    readyMadeHeading: "Fertige Layouts",
    readyMade: {
      "one-region": "Ein Bereich",
      "two-columns": "Zwei Spalten",
      "two-rows": "Zwei Zeilen",
      "three-columns": "Drei Spalten",
      "three-rows": "Drei Zeilen",
      "two-by-two": "Zwei mal zwei",
      "large-top": "Groß oben",
      "large-bottom": "Groß unten",
      "large-left": "Groß links",
      "large-right": "Groß rechts",
    },
    leftOutTitle: (count: number): string =>
      count === 1 ? "Ein Widget passt nicht" : `${count} Widgets passen nicht`,
    leftOutBody: (count: number): string =>
      count === 1
        ? "Das neue Layout hat zu wenige Bereiche. Dieses Widget wird entfernt. Mit „Rückgängig“ kannst du es wiederherstellen."
        : "Das neue Layout hat zu wenige Bereiche. Diese Widgets werden entfernt. Mit „Rückgängig“ kannst du sie wiederherstellen.",
    changeLayout: "Layout ändern",
    gridHeading: "Raster",
    columns: "Spalten",
    rows: "Zeilen",
    gap: "Abstand",
    regionsHeading: "Bereiche",
    regionsHint:
      "Klicke einen Bereich an, um ihn auszuwählen. Klicke einen anderen Bereich an, um ihn mit diesem zu verbinden, oder drücke Escape, um einen anderen auszuwählen. Klicke einen verbundenen oder geteilten Bereich doppelt an, um das rückgängig zu machen. Ziehe eine Linie zwischen Bereichen, um ihre Größe zu ändern.",
    joinStarted: (letter: string): string =>
      `Klicke einen anderen Bereich an, um ihn mit ${letter} zu verbinden.`,
    joinInvalid: "Das würde einen Bereich zerschneiden.",
    cancelJoin: "Abbrechen",
    regionCount: (count: number): string =>
      `${count} ${count === 1 ? "Bereich" : "Bereiche"}`,
    cell: (row: number, column: number): string =>
      `Zelle in Zeile ${row} und Spalte ${column}`,
    regionSize: (columns: number, rows: number): string =>
      `Bereich ${columns}×${rows}`,
    regionPixels: (width: number, height: number): string =>
      `${width}×${height} px`,
    betweenColumns: (first: number, second: number): string =>
      `Linie zwischen Spalte ${first} und ${second}`,
    betweenRows: (first: number, second: number): string =>
      `Linie zwischen Zeile ${first} und ${second}`,
    betweenRegions: (first: string, second: string): string =>
      `Linie zwischen Bereich ${first} und ${second}`,
    leftAndRight: (left: number, right: number): string =>
      `Links ${left} px, rechts ${right} px`,
    aboveAndBelow: (above: number, below: number): string =>
      `Oben ${above} px, unten ${below} px`,
    widgetNeeds: (name: string, pixels: number): string =>
      `${name} braucht mindestens ${pixels} px`,
    partNeeds: (pixels: number): string =>
      `Jeder Teil braucht mindestens ${pixels} px`,
    region: (name: string): string => `Bereich ${name}`,
    emptyRegion: "Leerer Bereich",
    emptyRegionHint: "Wähle ein Widget aus der Liste.",
    moveHere: "Hierher verschieben",
    swapWith: (name: string): string => `Mit ${name} tauschen`,
    movedTo: (name: string, region: string): string =>
      `${name} ist jetzt in Bereich ${region}`,
    swapped: (
      name: string,
      region: string,
      other: string,
      otherRegion: string
    ): string =>
      `${name} ist jetzt in Bereich ${region}, ${other} in Bereich ${otherRegion}`,
    noEmptyRegion: "Jeder Bereich enthält schon ein Widget.",
    layoutStepHint:
      "Zeichne zuerst die Bereiche und fülle sie dann im Tab Widgets.",
    widgetsStepHint:
      "Ziehe ein Widget in einen Bereich oder klicke es an, um den gewählten Bereich zu füllen.",
  },
};
