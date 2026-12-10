import type { AeoAuditResult } from 'aeo-lint';
import type { ToolFix, ToolResponsePayload } from './client.js';

export function formatLocalAuditText(res: AeoAuditResult): string {
  const lines: string[] = [];
  lines.push(`ParrotRank Local AEO Audit (Offline via aeo-lint) — ${res.target}`);
  lines.push(`AEO Score: ${res.aeo_score}/100`);
  lines.push(
    `Breakdown: robots=${res.breakdown.robots_score} | llms.txt=${res.breakdown.llms_txt_score} | schema=${res.breakdown.schema_score} | answer-first=${res.breakdown.answer_first_score}`
  );
  lines.push(
    `robots.txt: ${res.robots.present ? 'found' : 'missing'} | blocked search bots: ${
      res.robots.blockedSearchBots.join(', ') || 'none'
    }`
  );
  lines.push(
    `llms.txt: ${res.llms_txt.present ? 'found' : 'missing'} (llms-full.txt: ${
      res.llms_txt.fullPresent ? 'found' : 'missing'
    }) | links=${res.llms_txt.links.length}`
  );
  lines.push(
    `Schema: ${res.schema.validJsonLdCount}/${res.schema.jsonLdCount} JSON-LD (${
      res.schema.detectedTypes.join(', ') || 'none'
    }) | canonical=${res.schema.canonical ?? 'missing'}`
  );

  if (res.fixes.length === 0) {
    lines.push('Fixes: None — all technical AEO checks passed.');
  } else {
    lines.push(`Fixes (${res.fixes.length}):`);
    for (const fix of res.fixes) {
      lines.push(
        `  - [${fix.priority.toUpperCase()}] (${fix.category} -> ${fix.target}) ${fix.issue} -> ${fix.recommendation}`
      );
    }
  }

  lines.push('');
  lines.push(res.upgrade_prompt);
  return `${lines.join('\n')}\n`;
}

function formatFixesList(fixes: unknown): string[] {
  if (!Array.isArray(fixes) || fixes.length === 0) return [];
  const typed = fixes as ToolFix[];
  const lines: string[] = [`Fixes (${typed.length}):`];
  for (const f of typed) {
    lines.push(
      `  - [${String(f.priority ?? 'medium').toUpperCase()}] (${f.category ?? 'seo'} -> ${f.target ?? 'site'}) ${f.issue} -> ${f.recommendation}`
    );
  }
  return lines;
}

export function formatToolResponseText(toolName: string, payload: ToolResponsePayload): string {
  const lines: string[] = [];
  lines.push(`ParrotRank — ${toolName}`);

  if (payload.status === 'pending' && payload.job_id) {
    lines.push(`Status: pending (async job queued)`);
    lines.push(`Job ID: ${payload.job_id}`);
    if (payload.retry_after_seconds !== undefined) {
      lines.push(`Retry After: ${payload.retry_after_seconds}s`);
    }
    if (payload.next_step) {
      lines.push(`Next: ${payload.next_step}`);
    } else {
      lines.push(`Next: parrotrank job ${payload.job_id} --wait`);
    }
  }

  const metaParts: string[] = [];
  if (typeof payload.credits_charged === 'number') {
    metaParts.push(`charged=${payload.credits_charged} cr`);
  }
  if (typeof payload.credits_remaining === 'number') {
    metaParts.push(`remaining=${payload.credits_remaining} cr`);
  }
  if (typeof payload.cached === 'boolean') {
    metaParts.push(`cached=${payload.cached ? 'yes' : 'no'}`);
  }
  if (metaParts.length > 0) {
    lines.push(`Credits: ${metaParts.join(' | ')}`);
  }

  const summaryKeys = Object.keys(payload).filter(
    (k) =>
      ![
        'credits_charged',
        'credits_remaining',
        'cached',
        'fixes',
        'status',
        'job_id',
        'retry_after_seconds',
        'next_step',
      ].includes(k)
  );

  if (summaryKeys.length > 0) {
    const compactBody: Record<string, unknown> = {};
    for (const k of summaryKeys) {
      compactBody[k] = payload[k];
    }
    lines.push(JSON.stringify(compactBody, null, 2));
  }

  const fixLines = formatFixesList(payload.fixes);
  if (fixLines.length > 0) {
    lines.push('');
    lines.push(...fixLines);
  }

  return `${lines.join('\n')}\n`;
}

export function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
