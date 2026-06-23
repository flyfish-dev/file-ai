import PostalMime from 'postal-mime';
import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { createAnchor, createBlock, normalizeWhitespace } from '../engine/text.js';

const addressText = (value: any) => {
  const items = Array.isArray(value) ? value : value ? [value] : [];
  return items
    .map(item => item.name && item.address ? `${item.name} <${item.address}>` : item.address || item.name || '')
    .filter(Boolean)
    .join(', ');
};

const stripHtml = (value = '') => value
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>');

export const emailExtractor: DocumentExtractor = {
  id: 'email',
  extensions: ['eml', 'msg', 'mbox'],
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const source = input.extension === 'mbox'
      ? input.buffer.toString('utf8').replace(/^From .*$\n/m, '')
      : input.buffer;
    const email = await PostalMime.parse(source as any, {
      attachmentEncoding: 'arraybuffer',
      maxNestingDepth: 24,
      maxHeadersSize: 2 * 1024 * 1024,
    });
    const metaText = [
      `Subject: ${email.subject || input.filename}`,
      `From: ${addressText(email.from)}`,
      `To: ${addressText(email.to)}`,
      email.cc ? `Cc: ${addressText(email.cc)}` : '',
      email.date ? `Date: ${email.date}` : '',
    ].filter(Boolean).join('\n');
    const bodyText = normalizeWhitespace(email.text || stripHtml(email.html || ''));
    const attachmentText = (email.attachments || [])
      .map((attachment: any, index: number) => `${index + 1}. ${attachment.filename || 'attachment'} (${attachment.mimeType || 'unknown'})`)
      .join('\n');
    const entries = [
      { kind: 'email' as const, label: email.subject || input.filename, text: [metaText, bodyText].filter(Boolean).join('\n\n') },
      attachmentText ? { kind: 'attachment' as const, label: 'Attachments', text: attachmentText } : null,
    ].filter(Boolean) as Array<{ kind: 'email' | 'attachment'; label: string; text: string }>;
    const anchors = entries.map((entry, index) => createAnchor(index, entry.text, {
      id: `email-${index + 1}`,
      label: entry.label,
      source: { path: input.filename },
    }));
    const blocks = anchors.map((anchor, index) => createBlock(index, anchor, anchor.text, {
      kind: entries[index].kind,
      label: entries[index].label,
    }));

    return {
      title: email.subject || input.filename,
      anchors,
      blocks,
      outline: blocks.map((block, index) => ({
        id: `email-outline-${index + 1}`,
        anchorId: block.anchorId,
        label: block.label,
        level: 1,
      })),
      metadata: {
        subject: email.subject,
        date: email.date,
        attachmentCount: email.attachments?.length || 0,
      },
    };
  },
};
