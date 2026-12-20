import { useState, useCallback, useRef, useEffect } from 'react';
import { ChatMessage, Artist, UserRole } from '../types';
import { DEMO_CLIENT_PROFILE } from '../data/initialData';
import { createId } from '../domain/ids';
import { createSeedSnapshot } from '../infrastructure/storage/salonRepository';
import { realtimeClient } from '../services/realtimeClient';

export interface UseChatConciergeOptions {
  userRole: UserRole;
  artists: Artist[];
  initialMessages?: ChatMessage[];
  externalRevision?: number;
  onBroadcastToSwarm?: (type: string, payload: unknown) => void;
  onPersistChats?: (next: ChatMessage[], payload: unknown) => Promise<void> | void;
}

export function useChatConcierge({
  userRole,
  artists,
  initialMessages,
  externalRevision = 0,
  onBroadcastToSwarm,
  onPersistChats,
}: UseChatConciergeOptions) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(
    () => initialMessages ?? createSeedSnapshot().chats
  );
  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);

  useEffect(() => {
    chatMessagesRef.current = chatMessages;
  }, [chatMessages]);

  useEffect(() => {
    if (externalRevision > 0 && initialMessages) {
      chatMessagesRef.current = initialMessages;
      setChatMessages(initialMessages);
    }
  }, [externalRevision, initialMessages]);

  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(1);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => artists[0]?.id || 'artist-1');

  const mergeIncomingMessage = useCallback(
    (incoming: ChatMessage, incrementUnread: boolean) => {
      if (chatMessagesRef.current.some((m) => m.id === incoming.id)) return;
      const next = [...chatMessagesRef.current, incoming];
      chatMessagesRef.current = next;
      setChatMessages(next);
      if (incrementUnread) {
        setUnreadChatCount((c) => c + 1);
      }
      void Promise.resolve(
        onPersistChats?.(next, {
          threadId: incoming.threadId,
          msgId: incoming.id,
        })
      ).catch(() => undefined);
    },
    [onPersistChats]
  );

  // Hydrate persisted server chat messages on mount and subscribe to real-time WS events
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/chats', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { messages?: ChatMessage[] } | null) => {
        if (cancelled || !Array.isArray(data?.messages) || data.messages.length === 0) return;
        const existingIds = new Set(chatMessagesRef.current.map((m) => m.id));
        const serverExtras = data.messages.filter((m) => !existingIds.has(m.id));
        if (serverExtras.length > 0) {
          const merged = [...chatMessagesRef.current, ...serverExtras];
          chatMessagesRef.current = merged;
          setChatMessages(merged);
        }
      })
      .catch(() => undefined);

    const unsubWs = realtimeClient.subscribeEvents((event) => {
      if (event.type !== 'chat:message') return;
      const payload = (event.payload ?? {}) as { message?: ChatMessage };
      if (!payload.message) return;
      mergeIncomingMessage(payload.message, !isChatOpen);
    });

    return () => {
      cancelled = true;
      unsubWs();
    };
  }, [isChatOpen, mergeIncomingMessage]);

  const openChat = useCallback((artistOrId?: Artist | string) => {
    if (artistOrId) {
      const targetId = typeof artistOrId === 'string' ? artistOrId : artistOrId.id;
      if (targetId) {
        setActiveThreadId(targetId);
      }
    }
    setIsChatOpen(true);
    setUnreadChatCount(0);
  }, []);

  const closeChat = useCallback(() => {
    setIsChatOpen(false);
  }, []);

  const handleSendMessage = useCallback(
    (text: string, threadId: string, quoteAttachment?: ChatMessage['quoteAttachment']) => {
      const activeArt = artists.find((a) => a.id === threadId);
      const uniqueId = createId('msg');

      const newMsg: ChatMessage = {
        id: uniqueId,
        threadId,
        senderId: userRole === 'client' ? 'client-me' : threadId,
        senderName:
          userRole === 'client' ? DEMO_CLIENT_PROFILE.name : activeArt?.name || 'Master Artist',
        senderRole: userRole,
        recipientId: activeArt?.id || threadId,
        text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        quoteAttachment,
        origin: 'user',
      };

      const nextMessages = [...chatMessagesRef.current, newMsg];
      chatMessagesRef.current = nextMessages;
      setChatMessages(nextMessages);

      void Promise.resolve(
        onPersistChats?.(nextMessages, {
          threadId,
          msgId: newMsg.id,
        })
      ).catch((err) => {
        console.warn('[Chat] Persist failed cleanly:', err);
      });

      void fetch('/api/chats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          id: newMsg.id,
          threadId,
          recipientId: newMsg.recipientId,
          senderName: newMsg.senderName,
          senderRole: newMsg.senderRole,
          text: newMsg.text,
          quoteAttachment: newMsg.quoteAttachment,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const body = (await res.json()) as { message?: ChatMessage };
          if (body.message) {
            const reconciled = chatMessagesRef.current.map((m) =>
              m.id === body.message!.id ? body.message! : m
            );
            chatMessagesRef.current = reconciled;
            setChatMessages(reconciled);
          }
        })
        .catch(() => undefined);

      onBroadcastToSwarm?.('CHAT_MESSAGE_BUFFERED', {
        threadId,
        msgId: newMsg.id,
      });
    },
    [artists, onBroadcastToSwarm, onPersistChats, userRole]
  );

  return {
    chatMessages,
    isChatOpen,
    setIsChatOpen,
    unreadChatCount,
    setUnreadChatCount,
    activeThreadId,
    setActiveThreadId,
    openChat,
    closeChat,
    handleSendMessage,
  };
}
