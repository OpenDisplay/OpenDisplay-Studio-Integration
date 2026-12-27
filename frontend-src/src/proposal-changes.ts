/** What an AI assistant would change, in words. */

import { backgroundFields } from "./container-fields";
import { definitionFor } from "./item-fields";
import { strings } from "./strings";
import { findItem } from "./tree";
import type {
  Note,
  PrimitiveDefinition,
  ProposalChange,
  ProposalReview,
  StudioItem,
  WaitingProposal,
  WidgetDefinition,
} from "./types";
import { visibleText } from "./visible-text";

const MAX_LISTED = 100;

/** What names the settings of the elements. */
export interface Definitions {
  widgets: WidgetDefinition[];
  primitives: PrimitiveDefinition[];
}

type SettingChange = Extract<ProposalChange, { code: "changed" }>;

/** Settings that no definition has, by the way to them. */
const ownLabels = (): Record<string, string | undefined> => {
  const { fields, inspector, expression, proposals } = strings;
  return {
    x: fields.x,
    y: fields.y,
    width: fields.width,
    height: fields.height,
    "layout.padding": fields.innerPadding,
    visible: expression.visibleLabel,
    rotation: inspector.rotation,
    dithering: strings.dithering.label,
    background: fields.background,
    language: fields.language,
    timeFormat: fields.timeFormat,
    ...proposals.settings,
  };
};

/** The settings of an element that have a label of their own in this group of it. */
const labelledFields = (
  item: StudioItem,
  group: string,
  { widgets, primitives }: Definitions
): Array<{ key: string; label: string }> => {
  if (item.kind === "widget") {
    const widget = widgets.find(({ id }) => id === item.widget.type);
    if (group === "widget.sources") return widget?.sources ?? [];
    if (group !== "widget.options") return [];
    return widget?.options.flatMap(({ fields }) => fields) ?? [];
  }
  if (group === "background") return backgroundFields();
  if (item.kind === "container") return [];
  const isOfPrimitive = group === "primitive" || group === "expressions";
  return isOfPrimitive ? (definitionFor(item, primitives)?.fields ?? []) : [];
};

/** The label that the inspector has, or else the way to the setting. */
const labelOf = (
  path: string[],
  item: StudioItem | undefined,
  definitions: Definitions
): string => {
  const way = path.join(".");
  const group = path.slice(0, -1).join(".");
  const fields = item ? labelledFields(item, group, definitions) : [];
  const defined = fields.find(({ key }) => key === path.at(-1))?.label;
  const plain = way.replace(/^(frame|display|expressions)\./, "");
  const label = defined ?? ownLabels()[plain] ?? visibleText(way).text;
  return path[0] === "expressions" ? strings.proposals.template(label) : label;
};

/** All of it, because two long texts can differ only at the end. */
const quoted = (text: string): string =>
  strings.proposals.quoted(visibleText(text, Infinity).text);

const valueText = (value: unknown): string => {
  const text = strings.proposals;
  if (value === undefined || value === null) return text.notSet;
  if (typeof value === "boolean") return value ? text.yes : text.no;
  return typeof value === "string" ? quoted(value) : String(value);
};

/** Lists and the like are too much for a sentence. */
const isGroup = (value: unknown): boolean =>
  typeof value === "object" && value !== null;

const settingText = (
  { id, name, field, before, after }: SettingChange,
  review: ProposalReview,
  definitions: Definitions
): string => {
  const text = strings.proposals;
  const item =
    id === undefined ? undefined : findItem(review.dashboard.items, id);
  const label = labelOf(field, item, definitions);
  const setting =
    isGroup(before) || isGroup(after)
      ? text.changed(label)
      : text.now(label, valueText(after), valueText(before));
  return name === undefined ? setting : text.of(quoted(name), setting);
};

const changeText = (
  change: ProposalChange,
  review: ProposalReview,
  definitions: Definitions
): string => {
  const text = strings.proposals;
  switch (change.code) {
    case "added":
      return text.added(quoted(change.name));
    case "removed":
      return text.removed(quoted(change.name));
    case "reordered":
      return text.of(quoted(change.name), text.reordered);
    case "moved": {
      if (change.before !== null && change.before === change.after) {
        const other = text.otherContainer(quoted(change.after));
        return text.of(quoted(change.name), other);
      }
      const [before, after] = [change.before, change.after].map((container) =>
        container === null ? text.noContainer : quoted(container)
      );
      const place = text.now(text.isIn, after ?? "", before ?? "");
      return text.of(quoted(change.name), place);
    }
    case "changed":
      return settingText(change, review, definitions);
  }
};

/** A sentence for each change; after the first hundred only how many more there are. */
export const changeTexts = (
  review: ProposalReview,
  definitions: Definitions
): string[] => {
  const texts = review.changes
    .slice(0, MAX_LISTED)
    .map((change) => changeText(change, review, definitions));
  const more = review.changes.length - MAX_LISTED;
  return more > 0 ? [...texts, strings.proposals.more(more)] : texts;
};

/** The dashboard that a proposal changes or makes. */
export const proposalTitle = ({
  dashboardId,
  name,
}: WaitingProposal): string => {
  const { changesTo, newOne } = strings.proposals;
  const title = dashboardId === null ? newOne : changesTo;
  return title(visibleText(name).text);
};

/** What was left out because it is not possible any more. */
export const failedNote = ({ failed }: ProposalReview): Note | undefined => {
  if (failed.length === 0) return undefined;
  const names = failed.map(({ name }) =>
    name === null ? strings.inspector.dashboard : visibleText(name).text
  );
  return { ...strings.proposals.failed, names: [...new Set(names)] };
};
