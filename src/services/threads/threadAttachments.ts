import { useCallback, useState } from 'react';
import { GMessage } from '../gMailApi';
import { Attachment, InlineAttachment, extractAttachments, extractInlineAttachments, hasAttachments } from '../../helpers/emailParser';

export function useThreadAttachments() {
  const [messageAttachments, setMessageAttachments] = useState<Map<string, Attachment[]>>(new Map());
  const [inlineAttachments, setInlineAttachments] = useState<Map<string, Record<string, InlineAttachment>>>(new Map());

  const processEmailAttachments = useCallback((emails: GMessage[]) => {
    const attachmentsMap = new Map<string, Attachment[]>();
    const inlineAttachmentsMap = new Map<string, Record<string, InlineAttachment>>();

    emails.forEach(email => {
      if (hasAttachments(email) && email.payload && email.id) {
        const attachments = extractAttachments(email.payload);
        if (attachments.length > 0) attachmentsMap.set(email.id, attachments);
      }

      if (email.payload && email.id) {
        const inline = extractInlineAttachments(email.id, email.payload);
        if (Object.keys(inline).length > 0) inlineAttachmentsMap.set(email.id, inline);
      }
    });

    setMessageAttachments(attachmentsMap);
    setInlineAttachments(inlineAttachmentsMap);
  }, []);

  const clearAttachments = useCallback(() => {
    setMessageAttachments(new Map());
    setInlineAttachments(new Map());
  }, []);
  return { messageAttachments, inlineAttachments, processEmailAttachments, clearAttachments };
}
