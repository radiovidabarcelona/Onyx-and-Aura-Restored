import React, { useState, useEffect } from 'react';
import { X, Send, MessageSquare, Wifi } from 'lucide-react';
import { ChatMessage, Artist } from '../types';
import { IdentitySession } from '../domain/identity';
import { SafeImage } from './common/SafeImage';

interface ChatDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onSendMessage: (text: string, threadId: string, quote?: ChatMessage['quoteAttachment']) => void;
  artists: Artist[];
  activeThreadId?: string;
  onSelectThread?: (threadId: string) => void;
  userRole: 'client' | 'master';
  identitySession?: IdentitySession;
  wsStatus?: 'connecting' | 'connected' | 'disconnected';
  onBookService: (artist: Artist, serviceName: string, price: number) => void;
}

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  isOpen,
  onClose,
  messages,
  onSendMessage,
  artists,
  activeThreadId,
  onSelectThread,
  userRole,
  identitySession,
  wsStatus = 'disconnected',
  onBookService,
}) => {
  if (!isOpen) return null;

  return (
    <ChatDrawerContent
      onClose={onClose}
      messages={messages}
      onSendMessage={onSendMessage}
      artists={artists}
      activeThreadId={activeThreadId}
      onSelectThread={onSelectThread}
      userRole={userRole}
      identitySession={identitySession}
      wsStatus={wsStatus}
      onBookService={onBookService}
    />
  );
};

type ChatDrawerContentProps = Omit<ChatDrawerProps, 'isOpen'>;

const ChatDrawerContent: React.FC<ChatDrawerContentProps> = ({
  onClose,
  messages,
  onSendMessage,
  artists,
  activeThreadId,
  onSelectThread,
  userRole,
  identitySession,
  wsStatus = 'disconnected',
  onBookService,
}) => {
  const [selectedThreadId, setSelectedThreadId] = useState<string>(
    activeThreadId || artists[0]?.id || 'artist-1'
  );
  const [inputText, setInputText] = useState<string>('');
  const [includeQuote, setIncludeQuote] = useState<boolean>(false);

  useEffect(() => {
    if (activeThreadId && activeThreadId !== selectedThreadId) {
      setSelectedThreadId(activeThreadId);
    }
  }, [activeThreadId, selectedThreadId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSelectThread = (artistId: string) => {
    setSelectedThreadId(artistId);
    onSelectThread?.(artistId);
  };

  const activeArtist = artists.find((a) => a.id === selectedThreadId) || artists[0];
  const threadMessages = messages.filter((m) => m.threadId === selectedThreadId);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    let quoteAttachment: ChatMessage['quoteAttachment'] = undefined;
    if (includeQuote && userRole === 'master' && activeArtist?.services[0]) {
      const srv = activeArtist.services[0];
      quoteAttachment = {
        serviceName: srv.name,
        price: srv.priceUSD,
        currency: 'USD',
        durationMinutes: srv.durationMinutes,
      };
    }

    onSendMessage(inputText, selectedThreadId, quoteAttachment);
    setInputText('');
    setIncludeQuote(false);
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-[var(--surface)] border-l border-[var(--border)] shadow-xl flex flex-col text-[var(--text)]">
      {/* Drawer Header */}
      <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface)]">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-[var(--surface-muted)] text-[var(--accent)] border border-[var(--border)]">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-lg font-medium text-[var(--text)]">
                Studio Consultations
              </h3>
              <span
                className={`px-1.5 py-0.5 text-[10px] font-mono rounded border flex items-center gap-1 ${
                  wsStatus === 'connected'
                    ? 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/30'
                    : 'bg-amber-500/10 text-[var(--warning)] border-amber-500/30'
                }`}
              >
                <Wifi className="w-2.5 h-2.5" />
                <span>{wsStatus === 'connected' ? 'LIVE WS' : wsStatus.toUpperCase()}</span>
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Express + WebSocket Real-Time Atelier Chat (TLS)
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          aria-label="Close chat"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Live Sync & Passkey Attribution Notice */}
      <div className="px-5 py-2 bg-[var(--surface-muted)] border-b border-[var(--border)] text-[11px] font-mono text-[var(--text-secondary)] flex items-center justify-between gap-2">
        <span className="truncate">Synced via REST + /ws · .data/nailix-server.json</span>
        {identitySession?.authenticated && (
          <span className="shrink-0 text-[var(--success)]">
            ID: {identitySession.displayName || 'Passkey User'}
          </span>
        )}
      </div>

      {/* Artist Thread Switcher */}
      <div className="px-4 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] flex items-center gap-2 overflow-x-auto">
        {artists.map((art) => {
          const isActive = art.id === selectedThreadId;
          return (
            <button
              key={art.id}
              onClick={() => handleSelectThread(art.id)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition-colors cursor-pointer border ${
                isActive
                  ? 'bg-[var(--primary)] text-[var(--primary-fg)] border-[var(--primary)] font-medium'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <SafeImage
                src={art.avatar}
                fallbackSrc="/assets/images/avatar_master_artist_1790123890131.jpg"
                alt={art.name}
                className="w-5 h-5 rounded-full object-cover"
                referrerPolicy="no-referrer"
              />
              <span>{art.name.split(' ')[0]}</span>
            </button>
          );
        })}
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 p-5 overflow-y-auto space-y-4 bg-[var(--bg)]">
        {threadMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[var(--text-secondary)]">
            <p className="text-sm font-medium text-[var(--text)]">
              No previous consultation with {activeArtist?.name}.
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Send a message or attach a consultation quote to start a live studio thread.
            </p>
          </div>
        ) : (
          threadMessages.map((msg) => {
            const isMe =
              userRole === 'client' ? msg.senderRole === 'client' : msg.senderRole === 'master';

            return (
              <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] mb-1 font-mono">
                  <span>{msg.senderName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{msg.timestamp}</span>
                </div>

                <div
                  className={`max-w-[85%] rounded-xl p-3 text-xs leading-relaxed space-y-2 ${
                    isMe
                      ? 'bg-[var(--primary)] text-[var(--primary-fg)] rounded-tr-sm'
                      : 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] rounded-tl-sm'
                  }`}
                >
                  <p>{msg.text}</p>

                  {msg.inspirationImg && (
                    <div className="rounded-lg overflow-hidden border border-[var(--border)] my-1">
                      <SafeImage
                        src={msg.inspirationImg}
                        fallbackSrc="/assets/images/portfolio_cyber_chrome_1790123880263.jpg"
                        alt="Inspiration reference"
                        className="w-full h-32 object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  )}

                  {msg.quoteAttachment && (
                    <div className="p-2.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] space-y-2 text-[var(--text)]">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-[var(--accent)]">ATELIER QUOTE</span>
                        <span className="font-semibold tabular-nums">
                          ${msg.quoteAttachment.price} {msg.quoteAttachment.currency}
                        </span>
                      </div>
                      <p className="font-medium text-xs">{msg.quoteAttachment.serviceName}</p>
                      <p className="text-[10px] text-[var(--text-secondary)]">
                        {msg.quoteAttachment.durationMinutes} mins session
                      </p>

                      {userRole === 'client' && (
                        <button
                          onClick={() => {
                            if (activeArtist && msg.quoteAttachment) {
                              onBookService(
                                activeArtist,
                                msg.quoteAttachment.serviceName,
                                msg.quoteAttachment.price
                              );
                              onClose();
                            }
                          }}
                          className="w-full py-1.5 px-3 bg-[var(--primary)] text-[var(--primary-fg)] font-medium text-[11px] rounded-md hover:opacity-90 transition-opacity cursor-pointer"
                        >
                          Book Quoted Slot
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Input Area */}
      <form
        onSubmit={handleSend}
        className="p-4 bg-[var(--surface)] border-t border-[var(--border)] space-y-2.5"
      >
        {userRole === 'master' && (
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              id="includeQuote"
              checked={includeQuote}
              onChange={(e) => setIncludeQuote(e.target.checked)}
              className="w-3.5 h-3.5 accent-[var(--accent)] rounded cursor-pointer"
            />
            <label htmlFor="includeQuote" className="cursor-pointer text-[11px]">
              Attach standard booking quote ({activeArtist?.services[0]?.name})
            </label>
          </div>
        )}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={`Message ${activeArtist?.name || 'artist'}...`}
            className="flex-1 px-3 py-2 text-xs bg-[var(--surface-muted)] border border-[var(--border)] rounded-lg text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={!inputText.trim()}
            className="p-2 bg-[var(--primary)] text-[var(--primary-fg)] rounded-lg hover:opacity-90 transition-opacity disabled:opacity-40 cursor-pointer"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
