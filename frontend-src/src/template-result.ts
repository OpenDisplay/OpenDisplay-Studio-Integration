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

/** Keeps the result of one template up to date. `tell` gets nothing while there is none. */
export class TemplateWatch {
  private readonly tell: (answer?: TemplateAnswer) => void;
  private hass?: HomeAssistant;
  private question?: Question;
  private answer?: TemplateAnswer;
  /** From when a question waits until its answer is there, so there is never a second one. */
  private pending?: ReturnType<typeof setTimeout>;
  private clock?: ReturnType<typeof setTimeout>;

  constructor(tell: TemplateWatch["tell"]) {
    this.tell = tell;
  }

  /** The question about another text. Without one, there is nothing to ask any more. */
  public follow(question?: Question): void {
    clearTimeout(this.pending);
    clearTimeout(this.clock);
    this.pending = undefined;
    this.question = question;
    this.take(undefined);
    if (question) this.askIn(TYPING_PAUSE_MS);
  }

  public update(hass?: HomeAssistant): void {
    const previous = this.hass;
    this.hass = hass;
    this.askAfterNews(previous);
  }

  private take(answer?: TemplateAnswer): void {
    this.answer = answer;
    this.tell(answer);
  }

  /** After a question that failed, all news count: the connection may be back. */
  private askAfterNews(previous?: HomeAssistant): void {
    const { hass, question, answer } = this;
    if (!question || hass === previous) return;
    const isOld =
      !answer ||
      dependenciesChanged(answer.dependencies, previous?.states, hass?.states);
    if (isOld) this.askIn(STATE_REFRESH_DELAY_MS);
  }

  private askIn(delay: number): void {
    this.pending ??= setTimeout(() => void this.ask(), delay);
  }

  private async ask(): Promise<void> {
    clearTimeout(this.clock);
    const { hass, question } = this;
    const answer = hass && (await question?.(hass).catch(() => undefined));
    if (question !== this.question) return;
    this.pending = undefined;
    this.take(answer);
    if (answer?.dependencies.usesTime) {
      this.clock = setTimeout(() => this.askIn(0), CLOCK_REFRESH_MS);
    }
    // Only now it is known what the template reads, so a change on the way was missed.
    this.askAfterNews(hass);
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
