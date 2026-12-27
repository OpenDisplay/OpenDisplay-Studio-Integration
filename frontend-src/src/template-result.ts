import { VISIBLE_KEY } from "./expressions";
import {
  CLOCK_REFRESH_MS,
  dependenciesChanged,
  STATE_REFRESH_DELAY_MS,
} from "./preview-refresh";
import { strings } from "./strings";
import type { HomeAssistant, PreviewDependencies } from "./types";

/** Wait this long after the last key before asking for the result. */
const TYPING_PAUSE_MS = 300;
const MAX_SHOWN = 200;
const NO_VALUE = "—";

/** What a field gets from a template now, or why it gets nothing. */
export interface TemplateAnswer {
  value?: unknown;
  error?: string;
  dependencies: PreviewDependencies;
}

type Question = (hass: HomeAssistant) => Promise<TemplateAnswer>;

/** Keeps the result of one template up to date. `tell` gets it, or nothing without an answer. */
export class TemplateWatch {
  private readonly tell: (answer?: TemplateAnswer) => void;
  private hass?: HomeAssistant;
  private question?: Question;
  private answer?: TemplateAnswer;
  /** Another one for each time it is asked, so that an answer to an older one is dropped. */
  private request = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private dueAt = 0;

  constructor(tell: TemplateWatch["tell"]) {
    this.tell = tell;
  }

  /** The question about another text. Without one, there is nothing to ask any more. */
  public follow(question?: Question): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.request += 1;
    this.question = question;
    if (question) this.askWithin(TYPING_PAUSE_MS);
    else this.take(undefined);
  }

  public update(hass?: HomeAssistant): void {
    const previous = this.hass;
    this.hass = hass;
    this.askAfterChange(previous);
  }

  private take(answer?: TemplateAnswer): void {
    this.answer = answer;
    this.tell(answer);
  }

  private askAfterChange(previous?: HomeAssistant): void {
    const read = this.answer?.dependencies;
    if (
      read &&
      dependenciesChanged(read, previous?.states, this.hass?.states)
    ) {
      this.askWithin(STATE_REFRESH_DELAY_MS);
    }
  }

  /** A question that waits for less time already will see the new states, too. */
  private askWithin(delay: number): void {
    const dueAt = Date.now() + delay;
    if (this.timer !== undefined && this.dueAt <= dueAt) return;
    clearTimeout(this.timer);
    this.dueAt = dueAt;
    this.timer = setTimeout(() => void this.ask(), delay);
  }

  private async ask(): Promise<void> {
    this.timer = undefined;
    const { hass, question } = this;
    if (!hass || !question) return;
    this.request += 1;
    const { request } = this;
    const answer = await question(hass).catch(() => undefined);
    if (request !== this.request) return;
    this.take(answer);
    if (answer?.dependencies.usesTime) this.askWithin(CLOCK_REFRESH_MS);
    // Only now it is known what the template reads, so a change on the way was missed.
    this.askAfterChange(hass);
  }
}

const shortened = (text: string): string => {
  const characters = [...text];
  if (characters.length <= MAX_SHOWN) return text;
  return `${characters.slice(0, MAX_SHOWN).join("")}…`;
};

const valueText = (value: unknown): string => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return value === null || text.trim() === "" ? NO_VALUE : shortened(text);
};

export const resultText = (answer: TemplateAnswer, key: string): string => {
  const { now, nowShown, nowHidden } = strings.expression;
  if (answer.error !== undefined) return shortened(answer.error);
  if (key === VISIBLE_KEY) return answer.value ? nowShown : nowHidden;
  return now(valueText(answer.value));
};
