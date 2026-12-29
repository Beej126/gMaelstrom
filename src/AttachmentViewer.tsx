import React, { useEffect, useState } from 'react';
import {
  Box,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Typography,
} from '@mui/material';
import { Close as CloseIcon, Download as DownloadIcon } from '@mui/icons-material';
import mammoth from 'mammoth';
import { Attachment, bytesToArrayBuffer, decodeBase64ToBytes, decodeTextBytes } from './helpers/emailParser';

interface AttachmentViewerProps {
  open: boolean;
  onClose: () => void;
  attachment: Attachment;
  attachmentData?: string;
  onDownload: () => void;
  initialPosition?: { x: number; y: number };
  onActivate?: () => void;
  zIndex?: number;
}

type DragState = {
  pointerOffsetX: number;
  pointerOffsetY: number;
};

export type AttachmentPreviewKind = 'pdf' | 'image' | 'text' | 'docx' | 'unsupported';

export const getAttachmentPreviewKind = (attachment: Attachment): AttachmentPreviewKind => {
  const mimeType = attachment.mimeType?.toLowerCase() ?? '';
  const fileName = attachment.filename?.toLowerCase() ?? '';

  if (mimeType === 'application/pdf' || fileName.endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'text/plain' || fileName.endsWith('.txt')) return 'text';
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || fileName.endsWith('.docx')) return 'docx';
  return 'unsupported';
};

const AttachmentViewer: React.FC<AttachmentViewerProps> = ({
  open,
  onClose,
  attachment,
  attachmentData,
  onDownload,
  initialPosition = { x: 0, y: 0 },
  onActivate,
  zIndex,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string>('');
  const [docxHtml, setDocxHtml] = useState<string>('');
  const [dialogReady, setDialogReady] = useState(false);
  const [dragPosition, setDragPosition] = useState(initialPosition);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const previewKind = getAttachmentPreviewKind(attachment);

  useEffect(() => {
    if (!open) {
      setDragPosition(initialPosition);
      setDragState(null);
    }
  }, [initialPosition, open]);

  useEffect(() => {
    if (!dragState) return;

    const handlePointerMove = (event: MouseEvent) => {
      setDragPosition({
        x: event.clientX - dragState.pointerOffsetX,
        y: event.clientY - dragState.pointerOffsetY,
      });
    };

    const handlePointerUp = () => {
      setDragState(null);
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);

    return () => {
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
    };
  }, [dragState]);

  useEffect(() => {
    if (!open) {
      setDialogReady(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !dialogReady) return;

    setLoading(true);
    setError(null);
    setTextContent('');
    setDocxHtml('');

    setObjectUrl(previousUrl => {
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
      }
      return null;
    });

    if (!attachmentData) {
      return;
    }

    let cancelled = false;

    const loadPreview = async () => {
      try {
        const bytes = decodeBase64ToBytes(attachmentData);

        if (previewKind === 'pdf') {
          const buffer = bytesToArrayBuffer(bytes);
          const blob = new Blob([buffer], { type: 'application/pdf' });
          if (!cancelled) setObjectUrl(URL.createObjectURL(blob));
          return;
        }

        if (previewKind === 'image') {
          const buffer = bytesToArrayBuffer(bytes);
          const blob = new Blob([buffer], { type: attachment.mimeType || 'application/octet-stream' });
          if (!cancelled) setObjectUrl(URL.createObjectURL(blob));
          return;
        }

        if (previewKind === 'text') {
          if (!cancelled) {
            setTextContent(decodeTextBytes(bytes));
            setLoading(false);
          }
          return;
        }

        if (previewKind === 'docx') {
          const result = await mammoth.convertToHtml({ arrayBuffer: bytesToArrayBuffer(bytes) });
          if (!cancelled) {
            setDocxHtml(result.value);
            setLoading(false);
          }
          return;
        }

        if (!cancelled) {
          setError('Preview is not available for this file type.');
          setLoading(false);
        }
      } catch (previewError) {
        console.error(`Error initializing ${previewKind} viewer:`, previewError);
        if (!cancelled) {
          setError('Failed to load preview');
          setLoading(false);
        }
      }
    };

    void loadPreview();
    return () => {
      cancelled = true;
    };
  }, [attachment.mimeType, attachmentData, dialogReady, open, previewKind]);

  useEffect(() => () => {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }, [objectUrl]);

  const handleTitleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;

    onActivate?.();

    setDragState({
      pointerOffsetX: event.clientX - dragPosition.x,
      pointerOffsetY: event.clientY - dragPosition.y,
    });
  };

  return (
    <Dialog
      open={open}
      onClose={() => {}}
      onMouseDown={() => onActivate?.()}
      fullWidth
      maxWidth="lg"
      hideBackdrop
      disableEscapeKeyDown
      disableEnforceFocus
      disableRestoreFocus
      aria-labelledby="attachment-viewer-title"
      slotProps={{
        transition: {
          onEntered: () => setDialogReady(true),
          onExit: () => setDialogReady(false),
        },
      }}
      sx={{
        zIndex,
        pointerEvents: 'none',
        '& .MuiDialog-paper': {
          pointerEvents: 'auto',
          position: 'relative',
          height: '90vh',
          width: 'min(1200px, calc(100vw - 32px))',
          maxWidth: 'calc(100vw - 32px)',
          maxHeight: 'calc(100vh - 32px)',
          minWidth: 360,
          minHeight: 280,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          resize: 'both',
          transform: `translate(${dragPosition.x}px, ${dragPosition.y}px)`,
        },
      }}
    >
      <DialogTitle
        id="attachment-viewer-title"
        onMouseDown={handleTitleMouseDown}
        sx={{
          m: 0,
          p: 2,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1,
          cursor: dragState ? 'grabbing' : 'grab',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0, flex: 1 }}>
          <Box
            sx={{
              minWidth: 0,
              maxWidth: '100%',
              px: 1,
              py: 0.5,
              borderRadius: 1,
              border: theme => `1px solid ${theme.palette.divider}`,
              color: 'text.primary',
              userSelect: 'text',
            }}
          >
            <Typography
              variant="h6"
              component="div"
              sx={{
                display: 'block',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                userSelect: 'text',
                cursor: 'text',
              }}
            >
              {attachment.filename}
            </Typography>
          </Box>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <IconButton onClick={onDownload} aria-label="download" sx={{ borderRadius: '4px', p: 1 }}>
            <DownloadIcon />
          </IconButton>
          <IconButton edge="end" onClick={onClose} aria-label="close" size="small" sx={{ borderRadius: '4px', p: 1 }}>
            <CloseIcon />
          </IconButton>
        </Box>
      </DialogTitle>

      <DialogContent sx={{ p: 0, flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {loading && dialogReady && previewKind !== 'text' && (
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10,
            }}
          >
            <Paper sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, borderRadius: 1 }}>
              <CircularProgress size={30} sx={{ mr: 2 }} />
              <Typography>
                {previewKind === 'image' ? 'Loading image...' : previewKind === 'pdf' ? 'Loading PDF...' : previewKind === 'docx' ? 'Loading Word document...' : 'Loading preview...'}
              </Typography>
            </Paper>
          </Box>
        )}

        {error ? (
          <Box sx={{ p: 3, textAlign: 'center' }}>
            <Typography color="error" variant="h6">
              {error}
            </Typography>
            <Typography variant="body2" sx={{ mt: 1 }}>
              Please try downloading the file instead.
            </Typography>
          </Box>
        ) : previewKind === 'pdf' && objectUrl ? (
          <Box sx={{ width: '100%', height: '100%', overflow: 'auto', display: 'flex', justifyContent: 'center' }}>
            <iframe
              src={objectUrl}
              title={attachment.filename}
              style={{ border: 'none', width: '100%', height: '100%', maxWidth: '100%', backgroundColor: 'white' }}
              onLoad={() => setLoading(false)}
            />
          </Box>
        ) : previewKind === 'image' && objectUrl ? (
          <Box sx={{ width: '100%', height: '100%', overflow: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, backgroundColor: 'black' }}>
            <Box
              component="img"
              src={objectUrl}
              alt={attachment.filename}
              onLoad={() => setLoading(false)}
              onError={() => {
                setError('Failed to load preview');
                setLoading(false);
              }}
              sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          </Box>
        ) : previewKind === 'text' ? (
          <Box sx={{ height: '100%', overflow: 'auto', p: 2 }}>
            <Paper variant="outlined" sx={{ p: 2, minHeight: '100%', backgroundColor: 'background.default' }}>
              <Typography
                component="pre"
                sx={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'Consolas, "Courier New", monospace', fontSize: 14, lineHeight: 1.5 }}
              >
                {textContent}
              </Typography>
            </Paper>
          </Box>
        ) : previewKind === 'docx' && docxHtml ? (
          <Box sx={{ width: '100%', height: '100%', overflow: 'auto', p: 3, backgroundColor: '#f3f4f6' }}>
            <iframe
              srcDoc={`<!doctype html><html><head><style>body{margin:0;background:#fff;color:#202124;font-family:Arial,sans-serif;line-height:1.5;padding:48px;box-sizing:border-box}img{max-width:100%;height:auto}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #c7c7c7;padding:6px 8px}p{margin:0 0 12px}@media(max-width:600px){body{padding:24px}}</style></head><body>${docxHtml}</body></html>`}
              title={attachment.filename}
              sandbox=""
              style={{ border: 'none', width: '100%', minHeight: '100%', display: 'block', backgroundColor: 'white' }}
            />
          </Box>
        ) : dialogReady ? (
          <Box sx={{ p: 3, textAlign: 'center' }}>
            <CircularProgress />
          </Box>
        ) : null}
        {/*
          The preview content is created only after the dialog transition finishes.
          The embedded browser PDF viewer was reflowing during modal open and
          consistently jumping from page 1 down into page 2. Initializing all
          preview types after `onEntered` keeps the lifecycle uniform and protects
          the PDF path from that layout-timing bug.
        */}
      </DialogContent>
    </Dialog>
  );
};

export default AttachmentViewer;