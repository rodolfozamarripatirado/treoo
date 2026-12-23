/** The AI could not help this time. The message is safe to show, and the work can go on by hand. */
export class AiUnavailableError extends Error {}
/** The daily limit was reached, so trying again in a few minutes does not help. */
export class AiLimitError extends AiUnavailableError {}
