import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Typography,
  useTheme,
} from '@mui/material';
import type { Theme } from '@mui/material/styles';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ReplyIcon from '@mui/icons-material/Reply';
import ForwardIcon from '@mui/icons-material/Forward';
import VisibilityIcon from '@mui/icons-material/Visibility';
import DownloadIcon from '@mui/icons-material/Download';
import ImageIcon from '@mui/icons-material/Image';
import DescriptionIcon from '@mui/icons-material/Description';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import PrintIcon from '@mui/icons-material/Print';
import { toast } from 'react-toastify';
import AttachmentViewer, { getAttachmentPreviewKind } from './AttachmentViewer';
import SenderFavicon, { MessageFaviconIcon } from './SenderFavicon';
import styles from './ThreadDetail.module.scss';
import { renderEmailHtml } from './helpers/renderEmailHtml';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';
import {
  Attachment,
  extractHtmlContent,
  formatFileSize,
  getDate,
  getFromParts,
  getHeaderValue,
  getSubject,
  getTo,
  InlineAttachment,
  isRead,
  processEmailContentForDarkMode,
  replaceInlineAttachments,
  splitQuotedEmailContent,
  decodeBase64ToArrayBuffer,
  decodeBase64ToBytes,
} from './helpers/emailParser';
import { addPdfAttachments } from './helpers/pdfAttachments';
import { getRecipientDisplays } from './helpers/messageFavicon';
import { getApiAttachmentData, GMessage, markApiThreadAsRead } from './services/gMailApi';
import { useSettings } from './services/ctxSettings';

interface EmailContentProps {
  email: GMessage;
  inlineAttachments: Map<string, Record<string, InlineAttachment>>;
  isDarkMode: boolean;
}

type ThreadAttachment = Attachment & {
  messageId: string;
  key: string;
};

type AttachmentState = {
  loading: boolean;
  data?: string;
  downloaded: boolean;
  error?: string;
};

type OpenThreadAttachmentViewer = {
  id: string;
  attachment: ThreadAttachment;
  initialPosition: { x: number; y: number };
};

const bringViewerToFront = <T extends { id: string }>(viewers: T[], viewerId: string): T[] => {
  const viewerIndex = viewers.findIndex(viewer => viewer.id === viewerId);
  if (viewerIndex < 0 || viewerIndex === viewers.length - 1) return viewers;

  const nextViewers = [...viewers];
  const [viewer] = nextViewers.splice(viewerIndex, 1);
  nextViewers.push(viewer);
  return nextViewers;
};

interface AttachmentChipRowProps {
  attachments: ThreadAttachment[];
  onAttachmentClick: (attachment: ThreadAttachment) => Promise<void>;
  attachmentState: Record<string, AttachmentState>;
  getAttachmentIcon: (mimeType: string) => React.ReactNode;
  theme: Theme;
  label: string;
}

const EmailHtml: React.FC<{ html: string; color: string; linkColor: string; isDarkMode: boolean }> = ({ html, color, linkColor, isDarkMode }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const { cleanRedirectLinks, linkRules } = useSettings();

  useEffect(() => {
    if (hostRef.current) renderEmailHtml(hostRef.current, html, isDarkMode, cleanRedirectLinks ? linkRules : []);
  }, [html, isDarkMode, cleanRedirectLinks, linkRules]);

  return (
    <div
      ref={hostRef}
      className={styles.threadHtmlReset}
      style={{ color, ['--email-link-color' as string]: linkColor }}
    />
  );
};

const EmailContent: React.FC<EmailContentProps> = ({ email, inlineAttachments, isDarkMode }) => {
  const [content, setContent] = useState<string>('');
  const [quotedContent, setQuotedContent] = useState<string>('');
  const [hasQuotedContent, setHasQuotedContent] = useState(false);
  const [showQuotedContent, setShowQuotedContent] = useState(false);
  const [loading, setLoading] = useState(true);
  const theme = useTheme();

  useEffect(() => {
    const processEmailContent = async () => {
      setLoading(true);

      try {
        let htmlContent = extractHtmlContent(email.payload!);
        if (!htmlContent && email.snippet) {
          htmlContent = `<p>${email.snippet}...</p><p><i>(Full message content not available)</i></p>`;
        }

        if (!htmlContent) htmlContent = '<p>No content available</p>';

        if (email.id && inlineAttachments.has(email.id)) {
          htmlContent = await replaceInlineAttachments(
            htmlContent,
            inlineAttachments.get(email.id) || {},
            getApiAttachmentData
          );
        }

        const processedContent = processEmailContentForDarkMode(htmlContent, isDarkMode, theme.palette.background.paper);
        const splitContent = splitQuotedEmailContent(processedContent);

        setContent(splitContent.visibleHtml || processedContent);
        setQuotedContent(splitContent.quotedHtml);
        setHasQuotedContent(splitContent.hasQuotedContent);
      } catch (error) {
        console.error(`Error processing email content for ${email.id}:`, error);
        setContent('<p>Error loading content</p>');
        setQuotedContent('');
        setHasQuotedContent(false);
      } finally {
        setLoading(false);
      }
    };

    processEmailContent();
  }, [email.id, email.payload, email.snippet, inlineAttachments, isDarkMode, theme.palette.background.paper]);

  useEffect(() => {
    setShowQuotedContent(false);
  }, [email.id]);

  if (loading) {
    return (
      <Box display="flex" justifyContent="center" p={2}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  return (
    <Box>
      <EmailHtml
        html={content}
        isDarkMode={isDarkMode}
        color={isDarkMode ? theme.palette.grey[300] : theme.palette.text.primary}
        linkColor={isDarkMode ? theme.palette.primary.light : theme.palette.primary.main}
      />

      {hasQuotedContent && quotedContent && (
        <Box sx={{ mt: 1.5 }}>
          <Chip
            clickable
            label="..."
            onClick={() => setShowQuotedContent(previous => !previous)}
            size="small"
            variant="outlined"
            title={showQuotedContent ? 'Hide previous thread content' : 'Show previous thread content'}
            aria-label={showQuotedContent ? 'Hide previous thread content' : 'Show previous thread content'}
            sx={{
              height: 13,
              borderRadius: 999,
              backgroundColor: theme.palette.mode === 'dark' ? theme.palette.grey[800] : theme.palette.grey[200],
              fontWeight: 700,
              letterSpacing: '0.08em',
              '& .MuiChip-label': {
                display: 'flex',
                alignItems: 'center',
                paddingTop: 0,
                paddingBottom: 0.75,
                fontWeight: 800,
                lineHeight: 1,
              },
              '&:hover': {
                backgroundColor: theme.palette.mode === 'dark' ? theme.palette.grey[700] : theme.palette.grey[300],
              },
            }}
          />

          {showQuotedContent && (
            <Box
              sx={{
                mt: 1.5,
                pt: 1.5,
                borderTop: `1px solid ${theme.palette.divider}`,
              }}
            >
              <EmailHtml
                html={quotedContent}
                isDarkMode={isDarkMode}
                color={isDarkMode ? theme.palette.grey[300] : theme.palette.text.primary}
                linkColor={isDarkMode ? theme.palette.primary.light : theme.palette.primary.main}
              />
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};

const formatDate = (date: Date) => new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
}).format(date);

const formatAddressDisplay = (value: string) => value.replace(/<([^<>]+)>/g, '$1');

const applyReadState = (message: GMessage, asRead: boolean): GMessage => ({
  ...message,
  labelIds: asRead
    ? (message.labelIds ?? []).filter(labelId => labelId !== 'UNREAD')
    : Array.from(new Set([...(message.labelIds ?? []), 'UNREAD'])),
});

const getAttachmentIcon = (mimeType: string) => {
  if (mimeType.startsWith('image/')) return <ImageIcon fontSize="small" color="primary" />;
  if (mimeType === 'application/pdf') return <PictureAsPdfIcon fontSize="small" color="error" />;
  if (mimeType.includes('document') || mimeType.includes('msword') || mimeType.includes('wordprocessing')) {
    return <DescriptionIcon fontSize="small" color="primary" />;
  }
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel')) {
    return <DescriptionIcon fontSize="small" color="success" />;
  }
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) {
    return <DescriptionIcon fontSize="small" color="warning" />;
  }
  return <InsertDriveFileIcon fontSize="small" color="action" />;
};

const AttachmentChipRow: React.FC<AttachmentChipRowProps> = ({
  attachments,
  onAttachmentClick,
  attachmentState,
  getAttachmentIcon,
  theme,
  label,
}) => {
  if (!attachments.length) return null;

  const getAttachmentActionLabel = (attachment: ThreadAttachment) =>
    getAttachmentPreviewKind(attachment) === 'unsupported' ? 'download file' : 'open preview';

  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 1,
      }}
    >
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, mr: 0.5 }}>
        <AttachFileIcon fontSize="small" color="action" />
        <Typography variant="subtitle2" fontWeight={600}>
          {label}
        </Typography>
      </Box>

      {attachments.map(attachment => (
        <Box
          key={attachment.key}
          component="button"
          type="button"
          onClick={() => void onAttachmentClick(attachment)}
          title={`${attachment.filename} (${formatFileSize(attachment.size)}) - ${getAttachmentActionLabel(attachment)}`}
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.75,
            maxWidth: '100%',
            px: 1,
            py: 0.75,
            borderRadius: 999,
            border: `1px solid ${theme.palette.divider}`,
            backgroundColor: theme.palette.action.hover,
            cursor: 'pointer',
            textAlign: 'left',
            appearance: 'none',
            font: 'inherit',
            color: 'inherit',
            transition: 'background-color 120ms ease, border-color 120ms ease',
            '&:hover': {
              backgroundColor: theme.palette.action.selected,
            },
            '&:focus-visible': {
              outline: `2px solid ${theme.palette.primary.main}`,
              outlineOffset: 2,
            },
          }}
        >
          <Box sx={{ position: 'relative', display: 'inline-flex', mr: 0.25 }}>
            {getAttachmentIcon(attachment.mimeType)}
            <Box
              sx={{
                position: 'absolute',
                right: -5,
                bottom: -5,
                width: 13,
                height: 13,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: theme.palette.background.paper,
                border: `1px solid ${theme.palette.divider}`,
                color: theme.palette.text.secondary,
                boxShadow: theme.shadows[1],
              }}
            >
              {attachmentState[attachment.key]?.loading ? (
                <CircularProgress size={8} thickness={7} />
              ) : getAttachmentPreviewKind(attachment) !== 'unsupported' ? (
                <VisibilityIcon sx={{ fontSize: 8 }} />
              ) : (
                <DownloadIcon sx={{ fontSize: 8 }} />
              )}
            </Box>
          </Box>
          <Typography
            variant="body2"
            sx={{
              maxWidth: { xs: 180, sm: 220, md: 280 },
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: 500,
            }}
          >
            {attachment.filename}
          </Typography>
        </Box>
      ))}
    </Box>
  );
};

const ThreadDetail: React.FC = () => {
  const { threadId } = useParams<{ threadId: string }>();
  const { getCachedThreadMessages, inlineAttachments, messageAttachments, setCachedThreadReadState } = useDataCache();
  const settings = useSettings();
  const navigate = useNavigate();
  const theme = useTheme();
  const isDarkMode = theme.palette.mode === 'dark';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<GMessage[]>([]);
  const [attachmentState, setAttachmentState] = useState<Record<string, AttachmentState>>({});
  const [openViewers, setOpenViewers] = useState<OpenThreadAttachmentViewer[]>([]);
  const [printing, setPrinting] = useState(false);
  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [embeddingPdf, setEmbeddingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const autoMarkedThreadIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    (async () => {
      if (!threadId) return;

      setLoading(true);
      setError(null);
      try {
        const messages = await getCachedThreadMessages(threadId);
        setThreadMessages(messages);
      } catch (threadError: unknown) {
        setError(`Failed to load thread: ${threadError instanceof Error ? threadError.message : 'Unknown error'}`);
      } finally {
        setLoading(false);
      }
    })();
  }, [getCachedThreadMessages, threadId]);

  const orderedMessages = useMemo(() => [...threadMessages].sort((left, right) => {
    const leftDate = Date.parse(getDate(left) || '') || 0;
    const rightDate = Date.parse(getDate(right) || '') || 0;
    return leftDate - rightDate;
  }), [threadMessages]);

  const threadAttachments = useMemo<ThreadAttachment[]>(() => orderedMessages.flatMap(message => {
    if (!message.id) return [];

    return (messageAttachments.get(message.id) ?? []).map((attachment, index) => ({
      ...attachment,
      messageId: message.id!,
      key: `${message.id}:${attachment.id}:${index}`,
    }));
  }), [messageAttachments, orderedMessages]);

  const latestMessage = orderedMessages.length ? orderedMessages[orderedMessages.length - 1] : null;
  const messagesForDisplay = settings.threadMessagesNewestFirst ? [...orderedMessages].reverse() : orderedMessages;
  const isThreadRead = orderedMessages.every(message => isRead(message));

  const applyThreadReadState = useCallback((asRead: boolean) => {
    setThreadMessages(prev => prev.map(message => applyReadState(message, asRead)));
    setCachedThreadReadState(threadId!, asRead);
  }, [setCachedThreadReadState, threadId]);

  useEffect(() => {
    if (!threadId) return;
    autoMarkedThreadIds.current.delete(threadId);
  }, [threadId]);

  useEffect(() => {
    if (!threadId || !orderedMessages.length || isThreadRead || autoMarkedThreadIds.current.has(threadId)) return;

    autoMarkedThreadIds.current.add(threadId);
    applyThreadReadState(true);
    void markApiThreadAsRead(threadId, true);
  }, [applyThreadReadState, isThreadRead, orderedMessages.length, threadId]);

  const fetchAttachmentData = useCallback(async (attachment: ThreadAttachment): Promise<string | undefined> => {
    if (attachmentState[attachment.key]?.data) return attachmentState[attachment.key].data;

    if (attachment.data) {
      setAttachmentState(prev => ({
        ...prev,
        [attachment.key]: {
          loading: false,
          downloaded: true,
          data: attachment.data,
        },
      }));
      return attachment.data;
    }

    if (!attachment.attachmentId) {
      setAttachmentState(prev => ({
        ...prev,
        [attachment.key]: {
          loading: false,
          downloaded: false,
          error: 'No attachment ID available',
        },
      }));
      return undefined;
    }

    setAttachmentState(prev => ({
      ...prev,
      [attachment.key]: {
        loading: true,
        downloaded: false,
      },
    }));

    try {
      const data = await getApiAttachmentData(attachment.messageId, attachment.attachmentId);
      setAttachmentState(prev => ({
        ...prev,
        [attachment.key]: {
          loading: false,
          data,
          downloaded: true,
        },
      }));
      return data;
    } catch (attachmentError) {
      console.error('Error downloading attachment:', attachmentError);
      setAttachmentState(prev => ({
        ...prev,
        [attachment.key]: {
          loading: false,
          downloaded: false,
          error: 'Failed to download attachment',
        },
      }));
      return undefined;
    }
  }, [attachmentState]);

  const downloadAttachment = useCallback((attachment: ThreadAttachment, base64Data: string) => {
    const buffer = decodeBase64ToArrayBuffer(base64Data);
    const blob = new Blob([buffer], { type: attachment.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.filename;
    document.body.appendChild(link);
    link.click();

    setTimeout(() => {
      URL.revokeObjectURL(url);
      document.body.removeChild(link);
    }, 100);
  }, []);

  const handleDownload = useCallback(async (attachment: ThreadAttachment) => {
    const data = await fetchAttachmentData(attachment);
    if (data) downloadAttachment(attachment, data);
  }, [downloadAttachment, fetchAttachmentData]);

  const handleThreadAttachmentClick = useCallback(async (attachment: ThreadAttachment) => {
    if (getAttachmentPreviewKind(attachment) !== 'unsupported') {
      await fetchAttachmentData(attachment);
      setOpenViewers(previous => ([
        ...previous,
        {
          id: `${attachment.key}:${Date.now()}`,
          attachment,
          initialPosition: {
            x: 24 * previous.length,
            y: 24 * previous.length,
          },
        },
      ]));
      return;
    }

    await handleDownload(attachment);
  }, [fetchAttachmentData, handleDownload]);

  const handleCloseViewer = useCallback((viewerId: string) => {
    setOpenViewers(previous => previous.filter(viewer => viewer.id !== viewerId));
  }, []);

  const handleActivateViewer = useCallback((viewerId: string) => {
    setOpenViewers(previous => bringViewerToFront(previous, viewerId));
  }, []);

  if (error) {
    return (
      <Box p={3} display="flex" flexDirection="column" alignItems="center">
        <Typography color="error" variant="h6" gutterBottom>
          {error}
        </Typography>
        <Button variant="contained" startIcon={<ArrowBackIcon />} onClick={() => navigate('/')}>
          Back to Threads
        </Button>
      </Box>
    );
  }

  if (loading || !latestMessage) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" height="100%" p={3}>
        <CircularProgress />
      </Box>
    );
  }

  const showThreadHeader = orderedMessages.length > 1;
  const closePdfDialog = () => {
    if (embeddingPdf) return;
    setPdfDialogOpen(false);
    setPdfError('');
  };

  const embedAttachments = async (pdfFile: File) => {
    setEmbeddingPdf(true);
    setPdfError('');
    try {
      const pdfBytes = await pdfFile.arrayBuffer();
      const attachments = [];
      for (const attachment of threadAttachments) {
        const data = attachment.data !== undefined ? attachment.data : await fetchAttachmentData(attachment);
        if (data === undefined) throw new Error(`Could not load attachment: ${attachment.filename}`);
        attachments.push({ name: attachment.filename, mimeType: attachment.mimeType, data: decodeBase64ToBytes(data) });
      }
      const output = await addPdfAttachments(pdfBytes, attachments);
      const url = URL.createObjectURL(new Blob([new Uint8Array(output).buffer], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${pdfFile.name.replace(/\.pdf$/i, '')} - with attachments.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setPdfDialogOpen(false);
      toast.success('PDF with attachments downloaded.');
    } catch (embedError) {
      console.error('Failed to add attachments to PDF:', embedError);
      setPdfError(embedError instanceof Error ? embedError.message : 'Could not add attachments to this PDF.');
    } finally {
      setEmbeddingPdf(false);
    }
  };

  const printThread = async () => {
    setPrinting(true);
    let frame: HTMLIFrameElement | undefined;
    let restoreTitle: (() => void) | undefined;
    try {
      const messages = await Promise.all(messagesForDisplay.map(async message => {
        let html = extractHtmlContent(message.payload!);
        if (!html && message.snippet) {
          const text = document.createElement('p');
          text.textContent = `${message.snippet}...`;
          html = text.outerHTML;
        }
        if (!html) html = '<p>No content available</p>';
        if (message.id && inlineAttachments.has(message.id)) {
          html = await replaceInlineAttachments(html, inlineAttachments.get(message.id) || {}, getApiAttachmentData);
        }
        return { message, html };
      }));

      frame = document.createElement('iframe');
      frame.title = 'Print thread';
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0';
      document.body.appendChild(frame);
      const printDocument = frame.contentDocument;
      const printWindow = frame.contentWindow;
      if (!printDocument || !printWindow) throw new Error('Could not create print view');
      const printTitle = getSubject(latestMessage)?.trim() || 'Email thread';
      printDocument.title = printTitle;
      const style = printDocument.createElement('style');
      style.textContent = `
        body { font: 14px Arial, sans-serif; color: #111; margin: 20px; }
        article { border-bottom: 1px solid #aaa; padding-bottom: 20px; margin-bottom: 24px; }
        h1 { font-size: 20px; margin: 0 0 12px; overflow-wrap: anywhere; }
        .details { margin-bottom: 16px; line-height: 1.5; overflow-wrap: anywhere; }
        .details div { margin: 2px 0; }
      `;
      printDocument.head.appendChild(style);
      const images: HTMLImageElement[] = [];
      for (const { message, html } of messages) {
        const article = printDocument.createElement('article');
        const title = printDocument.createElement('h1');
        title.textContent = getSubject(message) || '(No subject)';
        article.appendChild(title);
        const details = printDocument.createElement('div');
        details.className = 'details';
        const sender = getFromParts(message);
        const date = getDate(message);
        const attachments = message.id ? messageAttachments.get(message.id) ?? [] : [];
        for (const line of [
          `From: ${formatAddressDisplay(sender.name || sender.address || 'Unknown Sender')}${sender.name && sender.address && sender.name !== sender.address ? ` (${sender.address})` : ''}`,
          `To: ${formatAddressDisplay(getTo(message).join(', ')) || 'me'}`,
          date ? `Date: ${formatDate(new Date(date))}` : '',
          attachments.length ? `Attachments: ${attachments.map(attachment => attachment.filename).join(', ')}` : '',
        ]) {
          if (!line) continue;
          const row = printDocument.createElement('div');
          row.textContent = line;
          details.appendChild(row);
        }
        article.appendChild(details);
        const host = printDocument.createElement('div');
        article.appendChild(host);
        printDocument.body.appendChild(article);
        renderEmailHtml(host, html, false, settings.cleanRedirectLinks ? settings.linkRules : []);
        images.push(...Array.from(host.shadowRoot?.querySelectorAll('img') ?? []));
      }
      await Promise.race([
        Promise.all(images.map(image => image.complete ? Promise.resolve() : new Promise<void>(resolve => {
          image.addEventListener('load', () => resolve(), { once: true });
          image.addEventListener('error', () => resolve(), { once: true });
        }))),
        new Promise<void>(resolve => setTimeout(resolve, 5000)),
      ]);
      const printFrame = frame;
      const previousTitle = document.title;
      document.title = printTitle;
      restoreTitle = () => {
        if (document.title === printTitle) document.title = previousTitle;
      };
      printWindow.addEventListener('afterprint', () => {
        restoreTitle?.();
        printFrame.remove();
        if (threadAttachments.length) {
          setPdfError('');
          setPdfDialogOpen(true);
        }
      }, { once: true });
      printWindow.focus();
      printWindow.print();
    } catch (printError) {
      restoreTitle?.();
      frame?.remove();
      console.error('Failed to prepare thread for printing:', printError);
      toast.error('Could not prepare this thread for printing.');
    } finally {
      setPrinting(false);
    }
  };

  const threadActions = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
    <IconButton
      aria-label="Return to thread list"
      title="Return to thread list"
      size="small"
      onClick={() => navigate('/')}
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'action.hover', flexShrink: 0 }}
    >
      <ArrowBackIcon fontSize="small" />
    </IconButton>
    <IconButton
      aria-label="Print thread"
      title="Print thread or save as PDF"
      size="small"
      disabled={printing}
      onClick={() => void printThread()}
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'action.hover' }}
    >
      <PrintIcon fontSize="small" />
    </IconButton>
    <IconButton
      aria-label="Reply"
      title="Reply"
      size="small"
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'action.hover' }}
    >
      <ReplyIcon fontSize="small" />
    </IconButton>
    <IconButton
      aria-label="Forward"
      title="Forward"
      size="small"
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'action.hover' }}
    >
      <ForwardIcon fontSize="small" />
    </IconButton>
    </Box>
  );

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Dialog open={pdfDialogOpen} onClose={closePdfDialog} fullWidth maxWidth="sm">
        <DialogTitle>Add attachments to your PDF?</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2 }}>If you saved the thread as a PDF, choose it here to create a new copy containing all {threadAttachments.length} original attachment{threadAttachments.length === 1 ? '' : 's'}. You can skip this if you printed or cancelled.</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Open the resulting PDF in a viewer that supports embedded attachments to access the files.</Typography>
          {pdfError && <Alert severity="error" sx={{ mb: 2 }}>{pdfError}</Alert>}
          <Button variant="contained" component="label" disabled={embeddingPdf}>
            Choose PDF
            <input type="file" accept="application/pdf,.pdf" hidden onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void embedAttachments(file);
            }} />
          </Button>
          {embeddingPdf && <Typography variant="body2" sx={{ mt: 1 }}>Adding attachments…</Typography>}
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={closePdfDialog} disabled={embeddingPdf} sx={{ bgcolor: 'action.hover' }}>Skip</Button>
        </DialogActions>
      </Dialog>
      <div className="email-list-container" style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {showThreadHeader && (
            <Paper
              elevation={0}
              sx={{
                p: 1,
                flexShrink: 0,
                maxHeight: '40%',
                overflowY: 'auto',
                borderBottom: `1px solid ${theme.palette.divider}`,
                backgroundColor: theme.palette.background.paper,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {threadActions}
                <Typography variant="h5" fontWeight="600" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  {getSubject(latestMessage) || '(No subject)'}
                </Typography>
              </Box>
              <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="body2" color="text.secondary">
                  {orderedMessages.length} messages in this thread
                </Typography>
                <IconButton
                  size="small"
                  onClick={() => settings.setThreadMessagesNewestFirst(!settings.threadMessagesNewestFirst)}
                  title={settings.threadMessagesNewestFirst ? 'Show oldest messages first' : 'Show newest messages first'}
                  aria-label={settings.threadMessagesNewestFirst ? 'Show oldest messages first' : 'Show newest messages first'}
                  sx={{ border: theme => `1px solid ${theme.palette.divider}`, borderRadius: 1, p: 0.25 }}
                >
                  {settings.threadMessagesNewestFirst ? <ArrowUpwardIcon fontSize="small" /> : <ArrowDownwardIcon fontSize="small" />}
                </IconButton>
              </Box>

              {!!threadAttachments.length && (
                <Box sx={{ mt: 2.25 }}>
                  <AttachmentChipRow
                    attachments={threadAttachments}
                    onAttachmentClick={handleThreadAttachmentClick}
                    attachmentState={attachmentState}
                    getAttachmentIcon={getAttachmentIcon}
                    theme={theme}
                    label={`${threadAttachments.length} attachment${threadAttachments.length === 1 ? '' : 's'} across this thread`}
                  />
                </Box>
              )}
            </Paper>
          )}

        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            p: 0,
            bgcolor: theme.palette.mode === 'dark' ? theme.palette.background.default : '#f5f5f5',
          }}
        >
          {messagesForDisplay.map(message => {
            const unread = !isRead(message);
            const { name: parsedSenderName, address: senderAddress } = getFromParts(message);
            const senderName = formatAddressDisplay(parsedSenderName || 'Unknown Sender');
            const recipients = getRecipientDisplays(getHeaderValue(message, 'to'));
            const messageDate = getDate(message);
            const attachments = message.id ? messageAttachments.get(message.id) as Attachment[] | undefined : undefined;
            const messageAttachmentChips: ThreadAttachment[] = message.id
              ? (attachments ?? []).map((attachment, index) => ({
                  ...attachment,
                  messageId: message.id!,
                  key: `${message.id}:${attachment.id}:${index}`,
                }))
              : [];

            return (
              <Paper
                key={message.id}
                elevation={0}
                sx={{
                  p: 1,
                  mb: 2,
                  borderLeft: unread ? `4px solid ${theme.palette.primary.main}` : '4px solid transparent',
                  backgroundColor: theme.palette.background.paper,
                }}
              >
                <Box sx={{ position: 'sticky', top: 0, zIndex: 1, mx: -1, mt: -1, px: 1, pt: 1, mb: 2, pb: 2, backgroundColor: theme.palette.background.paper, maxHeight: '45vh', overflowY: 'auto' }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 1 }}>
                    {!showThreadHeader && threadActions}
                    <Typography variant="h6" fontWeight={unread ? 700 : 500} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      {getSubject(message) || '(No subject)'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" fontWeight={unread ? 600 : 400} sx={{ flexShrink: 0, ml: 'auto' }}>
                      {messageDate ? formatDate(new Date(messageDate)) : ''}
                    </Typography>
                  </Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                      <Box>
                        <Typography variant="subtitle1" fontWeight={unread ? 800 : 500} sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, flexWrap: 'wrap' }}>
                          <Box component="span" sx={{ fontSize: '0.875em', fontWeight: 400, color: 'text.secondary' }}>
                            From:
                          </Box>
                          <SenderFavicon message={message} darkMode={isDarkMode} />
                          <Box component="span">{senderName}</Box>
                          {senderAddress && senderAddress !== senderName && (
                            <Box component="span" sx={{ fontSize: '0.875em', fontWeight: 400, color: 'text.secondary' }}>
                              ({senderAddress})
                            </Box>
                          )}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" fontWeight={unread ? 600 : 400} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                          <Box component="span">To:</Box>
                          {recipients.length ? recipients.map((recipient, index) => <Box component="span" key={`${index}-${recipient.text}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                            <MessageFaviconIcon favicon={message.recipientFavicons?.[recipient.domain]} darkMode={isDarkMode} />
                            <Box component="span">{recipient.text}{index < recipients.length - 1 ? ',' : ''}</Box>
                          </Box>) : 'me'}
                        </Typography>
                      </Box>
                    </Box>

                  </Box>

                  {!!messageAttachmentChips.length && (
                    <Box sx={{ mt: 1.25 }}>
                      <AttachmentChipRow
                        attachments={messageAttachmentChips}
                        onAttachmentClick={handleThreadAttachmentClick}
                        attachmentState={attachmentState}
                        getAttachmentIcon={getAttachmentIcon}
                        theme={theme}
                        label={`${messageAttachmentChips.length} attachment${messageAttachmentChips.length === 1 ? '' : 's'}`}
                      />
                    </Box>
                  )}
                  <Divider sx={{ mt: 2 }} />
                </Box>

                <EmailContent
                  email={message}
                  inlineAttachments={inlineAttachments}
                  isDarkMode={isDarkMode}
                />

              </Paper>
            );
          })}

          {openViewers.map(viewer => (
            <AttachmentViewer
              key={viewer.id}
              open={true}
              onClose={() => handleCloseViewer(viewer.id)}
              onActivate={() => handleActivateViewer(viewer.id)}
              attachment={viewer.attachment}
              attachmentData={attachmentState[viewer.attachment.key]?.data}
              onDownload={() => void handleDownload(viewer.attachment)}
              initialPosition={viewer.initialPosition}
              zIndex={1300 + openViewers.findIndex(openViewer => openViewer.id === viewer.id)}
            />
          ))}
        </Box>
      </div>
    </Box>
  );
};

export default ThreadDetail;
