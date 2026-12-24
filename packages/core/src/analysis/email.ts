// Email / message rules. Links found in the text are scored with the URL rules.

import type { CheckResult, KeywordCategory, ReputationResult } from "../types.js";
import { normalizeUrl, validateUrl } from "../validation.js";
import type { KeywordRule } from "./keywords.js";
import { passed, runRules, score, type Analysis, type Rule } from "./score.js";
import { analyzeUrl } from "./url.js";

interface EmailContext {
  text: string;
  lower: string;
  keywords: KeywordRule[];
  /** What the reputation services said about the message's riskiest link. */
  reputation: ReputationResult[];
}

function matchesPhrase(haystack: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(haystack);
}

/** One rule per keyword category: strongest match, plus 5 per extra match, capped at 30. */
function keywordRule(category: KeywordCategory, label: string, detail: string): Rule<EmailContext> {
  return ({ lower, keywords }) => {
    const hits = keywords.filter((k) => k.category === category && matchesPhrase(lower, k.term));
    if (!hits.length) return passed(category, label, "None found.");
    return {
      id: category,
      label,
      detail: `${detail}: ${hits.slice(0, 4).map((h) => `“${h.term}”`).join(", ")}.`,
      severity: "fail",
      weight: Math.min(30, Math.max(...hits.map((h) => h.weight)) + (hits.length - 1) * 5),
    };
  };
}

const genericGreeting: Rule<EmailContext> = ({ text }) =>
  /\bdear (customer|user|client|member|valued|account holder|sir\/madam)/i.test(text)
    ? { id: "greeting", label: "Generic greeting", detail: "Real senders usually address you by name.", severity: "warn", weight: 8 }
    : null;

const alarmistTone: Rule<EmailContext> = ({ text }) => {
  const exclamations = (text.match(/!/g) ?? []).length;
  const capsWords = (text.match(/\b[A-Z]{4,}\b/g) ?? []).length;
  return exclamations >= 3 || capsWords >= 3
    ? { id: "tone", label: "Alarmist formatting", detail: "Heavy use of capitals or exclamation marks.", severity: "info", weight: 5 }
    : null;
};

const URL_IN_TEXT = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;

/** The first few links in a message, riskiest first. Text that isn't a scannable URL after all is dropped. */
function scoreLinks(text: string, keywords: KeywordRule[]): { link: string; analysis: Analysis }[] {
  const links = (text.match(URL_IN_TEXT) ?? []).map((link) => link.replace(/[.,;:!?]+$/, ""));
  return Array.from(new Set(links))
    .filter((link) => validateUrl(link) === null)
    .slice(0, 5)
    .map((link) => ({ link, analysis: analyzeUrl(link, keywords) }))
    .sort((a, b) => b.analysis.riskScore - a.analysis.riskScore);
}

/** The one link in a message most worth a reputation lookup, or null when it has none. */
export function riskiestLink(text: string, keywords: KeywordRule[]): string | null {
  const worst = scoreLinks(text, keywords)[0];
  return worst ? normalizeUrl(worst.link) : null;
}

const embeddedLinks: Rule<EmailContext> = ({ text, keywords, reputation }) => {
  const links = scoreLinks(text, keywords);
  const worst = links[0];
  if (!worst) return passed("links", "Links", "No links in the message.");

  if (worst.analysis.riskLevel === "low") {
    // the reputation checks carry the points; this only says which link they are about
    if (reputation.some((r) => r.status === "flagged")) {
      return { id: "links", label: "Suspicious link", detail: `Links to ${worst.link}, which is on a list of unsafe sites.`, severity: "fail", weight: 0 };
    }
    return passed("links", "Links", `${links.length} link${links.length > 1 ? "s" : ""} checked, none look risky.`);
  }
  const high = worst.analysis.riskLevel === "high";
  return {
    id: "links",
    label: "Suspicious link",
    detail: `Links to ${worst.link} (${worst.analysis.riskScore}% risk on its own).`,
    severity: high ? "fail" : "warn",
    weight: high ? 25 : 12,
  } satisfies CheckResult;
};

const EMAIL_RULES: Rule<EmailContext>[] = [
  keywordRule("threat", "Threatening language", "Threatens consequences"),
  keywordRule("urgency", "Urgency pressure", "Pushes you to act fast"),
  keywordRule("credential", "Credential request", "Asks for sign-in or financial details"),
  keywordRule("scam", "Scam wording", "Uses common scam phrases"),
  genericGreeting,
  alarmistTone,
  embeddedLinks,
];

/** `reputation` is about the message's riskiestLink(); `extraChecks` are made outside the rules, such as the API's AI check. */
export function analyzeEmail(text: string, keywords: KeywordRule[], reputation: ReputationResult[] = [], extraChecks: CheckResult[] = []): Analysis {
  const rules = runRules(EMAIL_RULES, { text, lower: text.toLowerCase(), keywords, reputation });
  return score("email", [...rules, ...extraChecks], reputation);
}
