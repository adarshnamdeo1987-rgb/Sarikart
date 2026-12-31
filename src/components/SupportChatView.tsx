import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Plus, Send } from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import type { SupportMessage, SupportThread, UserProfile } from '../types';

interface SupportChatViewProps {
  user: User | null;
  profile: UserProfile | null;
  onSignIn: () => Promise<void>;
}

export const SupportChatView: React.FC<SupportChatViewProps> = ({
  user,
  profile,
  onSignIn,
}) => {
  const isAdmin =
    Boolean(user?.emailVerified) &&
    (profile?.role === 'admin' ||
      profile?.role === 'staff' ||
      user?.email === ADMIN_BOOTSTRAP_EMAIL);

  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [newSubject, setNewSubject] = useState('');
  const [draftText, setDraftText] = useState('');
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  // Load support threads scoped by role
  useEffect(() => {
    if (!user) {
      setThreads([]);
      return;
    }
    const q = isAdmin
      ? query(collection(db, 'supportThreads'), orderBy('updatedAt', 'desc'), limit(40))
      : query(
          collection(db, 'supportThreads'),
          where('customerId', '==', user.uid),
          orderBy('updatedAt', 'desc'),
          limit(20)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SupportThread, 'id'>),
        }));
        setThreads(list);
        if (!activeThreadId && list.length > 0) {
          setActiveThreadId(list[0].id);
        }
      },
      (error) => {
        if (!isFirestoreOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'supportThreads');
        }
      }
    );
    return unsub;
  }, [user, isAdmin, activeThreadId]);

  // Load messages for selected thread
  useEffect(() => {
    if (!user || !activeThreadId) {
      setMessages([]);
      return;
    }
    const path = `supportThreads/${activeThreadId}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SupportMessage, 'id'>),
        }));
        setMessages(list);
      },
      (error) => {
        if (!isFirestoreOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      }
    );
    return unsub;
  }, [user, activeThreadId]);

  // Real-time WebSocket live room sync
  useEffect(() => {
    if (!user) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      if (isAdmin) {
        ws.send(JSON.stringify({ type: 'room:join', room: 'admin-inbox', role: 'admin' }));
      }
      if (activeThreadId) {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            room: `support:${activeThreadId}`,
            role: isAdmin ? 'admin' : 'customer',
          })
        );
      }
    };

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string) as {
          type?: string;
          id?: string;
          room?: string;
          payload?: SupportMessage;
        };
        if (
          data.type === 'chat:message' &&
          data.room === `support:${activeThreadId}` &&
          data.payload
        ) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === data.id)) return prev;
            return [...prev, { ...data.payload!, id: data.id || `ws_${Date.now()}` }];
          });
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => setWsConnected(false);
    return () => {
      ws.close();
    };
  }, [user, isAdmin, activeThreadId]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#E5E0D8] p-10">
          <MessageSquare className="w-8 h-8 text-[#8B1E24] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold text-[#1C1917]">
            SARI-KA Concierge & Live Support
          </h1>
          <p className="text-sm text-[#57534E] mt-2">
            Sign in with Google, email &amp; password, or scan your QR pass to chat with our Satna handloom stylists and support team.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="mt-6 px-6 py-3 bg-[#8B1E24] text-white text-sm font-medium"
          >
            Sign In (Google / Email / QR)
          </button>
        </div>
      </div>
    );
  }

  const createThread = async (e: React.FormEvent) => {
    e.preventDefault();
    const subject = newSubject.trim();
    if (subject.length < 2) return;
    const threadId = `thr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'supportThreads', threadId), {
        customerId: user.uid,
        customerName: (profile?.displayName || user.displayName || 'Customer').slice(0, 100),
        subject: subject.slice(0, 160),
        status: 'OPEN',
        lastMessage: 'Thread opened',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewSubject('');
      setActiveThreadId(threadId);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `supportThreads/${threadId}`);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThreadId || !draftText.trim()) return;
    const text = draftText.trim().slice(0, 1000);
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const senderName = (profile?.displayName || user.displayName || 'Customer').slice(0, 100);
    const senderRole = isAdmin ? 'admin' : 'customer';
    setDraftText('');

    const payload = {
      senderId: user.uid,
      senderName,
      senderRole,
      text,
      createdAt: serverTimestamp(),
    };

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat:message',
          id: msgId,
          room: `support:${activeThreadId}`,
          payload: { ...payload, createdAt: new Date().toISOString() },
        })
      );
    }

    try {
      await setDoc(doc(db, 'supportThreads', activeThreadId, 'messages', msgId), payload);
      await updateDoc(doc(db, 'supportThreads', activeThreadId), {
        lastMessage: text.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `supportThreads/${activeThreadId}/messages/${msgId}`
      );
    }
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="bg-white border border-[#E5E0D8] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#8B1E24] font-medium">
            Multi-Customer Support Desk · {wsConnected ? 'Live WebSocket Connected' : 'Connecting...'}
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917] mt-0.5">
            {isAdmin ? 'Admin Multi-Customer Support Inbox' : 'Live Concierge Chat'}
          </h1>
        </div>

        <form onSubmit={(e) => void createThread(e)} className="flex gap-2">
          <input
            type="text"
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
            placeholder="New inquiry topic (e.g. Blouse stitching)"
            className="w-64 px-3 py-2 border border-[#E5E0D8] text-xs"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            New Chat
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch min-h-[480px]">
        {/* Thread List */}
        <div className="lg:col-span-4 bg-white border border-[#E5E0D8] divide-y divide-[#E5E0D8]">
          {threads.length === 0 ? (
            <div className="p-6 text-xs text-[#57534E]">
              Start a new support conversation above to connect with SARI-KA Satna.
            </div>
          ) : (
            threads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveThreadId(t.id)}
                className={`w-full text-left p-4 transition-colors ${
                  activeThreadId === t.id ? 'bg-[#FAF8F5]' : 'hover:bg-[#FAF8F5]/60'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-[#78716C]">
                  <span>{t.customerName}</span>
                  <span className="font-mono">{t.status}</span>
                </div>
                <p className="text-sm font-semibold text-[#1C1917] mt-1">{t.subject}</p>
                {t.lastMessage && (
                  <p className="text-xs text-[#57534E] truncate mt-1">{t.lastMessage}</p>
                )}
              </button>
            ))
          )}
        </div>

        {/* Messages Pane */}
        <div className="lg:col-span-8 bg-white border border-[#E5E0D8] flex flex-col">
          {activeThread ? (
            <>
              <div className="px-6 py-4 border-b border-[#E5E0D8] flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#1C1917]">{activeThread.subject}</h2>
                  <p className="text-xs text-[#78716C]">{activeThread.customerName}</p>
                </div>
                <span className="font-mono text-xs text-[#8B1E24]">{activeThread.status}</span>
              </div>

              <div className="flex-1 p-6 space-y-3 overflow-y-auto max-h-[380px]">
                {messages.map((m) => {
                  const mine = m.senderId === user.uid;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <span className="text-[11px] text-[#78716C] mb-1">
                        {m.senderName} ({m.senderRole})
                      </span>
                      <div
                        className={`max-w-md px-4 py-2.5 text-sm border ${
                          mine
                            ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                            : 'bg-[#FAF8F5] text-[#1C1917] border-[#E5E0D8]'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => void sendMessage(e)}
                className="p-4 border-t border-[#E5E0D8] flex gap-2"
              >
                <input
                  type="text"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder="Write a message to SARI-KA support..."
                  className="flex-1 px-3.5 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#8B1E24] text-white text-xs font-medium"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#78716C]">
              Select or start a support thread to chat live.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
