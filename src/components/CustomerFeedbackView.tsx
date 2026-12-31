import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  MessageSquarePlus,
  Reply,
  Star,
  Trash2,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  CustomerFeedback,
  FeedbackCategory,
  Order,
  Product,
  UserProfile,
} from '../types';

const FEEDBACK_CATEGORIES: FeedbackCategory[] = [
  'Product Quality',
  'Courier & Delivery',
  'Billing & Support',
  'Overall Experience',
];

interface CustomerFeedbackViewProps {
  user: User | null;
  profile: UserProfile | null;
  feedbackList: CustomerFeedback[];
  products: Product[];
  orders: Order[];
  isErpOperator: boolean;
  onSignIn: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const CustomerFeedbackView: React.FC<CustomerFeedbackViewProps> = ({
  user,
  profile,
  feedbackList,
  products,
  orders,
  isErpOperator,
  onSignIn,
  onNotify,
}) => {
  const [filterCategory, setFilterCategory] = useState<'All' | FeedbackCategory>('All');
  const [rating, setRating] = useState<number>(5);
  const [category, setCategory] = useState<FeedbackCategory>('Product Quality');
  const [productName, setProductName] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const stats = useMemo(() => {
    const total = feedbackList.length;
    if (total === 0) {
      return { avg: '5.0', total: 0, fiveStarPct: 100 };
    }
    const sum = feedbackList.reduce((acc, f) => acc + (f.rating || 5), 0);
    const fiveStars = feedbackList.filter((f) => f.rating >= 4).length;
    return {
      avg: (sum / total).toFixed(1),
      total,
      fiveStarPct: Math.round((fiveStars / total) * 100),
    };
  }, [feedbackList]);

  const visibleFeedback = useMemo(() => {
    if (filterCategory === 'All') return feedbackList;
    return feedbackList.filter((f) => f.category === filterCategory);
  }, [feedbackList, filterCategory]);

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      await onSignIn();
      return;
    }
    const cleanComment = comment.trim();
    if (cleanComment.length < 3) {
      setStatusMsg('Please write at least a brief comment about your experience.');
      return;
    }

    setSubmitting(true);
    setStatusMsg(null);
    const id = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'feedback', id), {
        userId: user.uid,
        customerName: (profile?.displayName || user.displayName || 'Customer').slice(0, 100),
        rating: Math.max(1, Math.min(5, Math.round(rating))),
        category,
        ...(productName.trim() ? { productName: productName.trim().slice(0, 120) } : {}),
        ...(orderNumber.trim() ? { orderNumber: orderNumber.trim().slice(0, 40) } : {}),
        comment: cleanComment.slice(0, 1000),
        featured: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setComment('');
      setProductName('');
      setOrderNumber('');
      setRating(5);
      setStatusMsg('Thank you! Your verified review is now live.');
      onNotify?.('Customer feedback submitted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `feedback/${id}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminReply = async (fb: CustomerFeedback) => {
    const draft = (replyDrafts[fb.id] ?? fb.adminReply ?? '').trim();
    if (!draft) return;
    try {
      await updateDoc(doc(db, 'feedback', fb.id), {
        adminReply: draft.slice(0, 600),
        updatedAt: serverTimestamp(),
      });
      onNotify?.('Saved boutique response to customer review.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `feedback/${fb.id}`);
    }
  };

  const handleDeleteFeedback = async (fb: CustomerFeedback) => {
    try {
      await deleteDoc(doc(db, 'feedback', fb.id));
      onNotify?.('Feedback entry removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `feedback/${fb.id}`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header & Verified Rating Summary */}
      <div className="bg-white border border-[#E5E0D8] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <p className="text-xs text-[#8B1E24] font-medium">
            Verified Customer Reviews · Satna Storefront &amp; Courier Feedback
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917] mt-1">
            Customer Feedback &amp; Experience Ratings
          </h1>
          <p className="text-xs text-[#57534E] mt-1 max-w-2xl">
            Read verified reviews from SARI-KA customers on handloom saree quality, bridal lehengas, billing clarity, and Satna courier delivery speed.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4 border-t lg:border-t-0 lg:border-l border-[#E5E0D8] pt-4 lg:pt-0 lg:pl-6 shrink-0">
          <div>
            <p className="text-[11px] text-[#78716C]">Average Rating</p>
            <p className="font-mono text-2xl font-semibold text-[#1C1917] tabular-nums flex items-center gap-1 mt-0.5">
              <span>{stats.avg}</span>
              <Star className="w-4 h-4 fill-[#B4843E] text-[#B4843E]" />
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#78716C]">Reviews</p>
            <p className="font-mono text-2xl font-semibold text-[#1C1917] tabular-nums mt-0.5">
              {stats.total}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#78716C]">Positive</p>
            <p className="font-mono text-2xl font-semibold text-[#166534] tabular-nums mt-0.5">
              {stats.fiveStarPct}%
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Submit Feedback Form */}
        <div className="lg:col-span-4 bg-white border border-[#E5E0D8] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-[#8B1E24]" />
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Share Your Feedback
            </h2>
          </div>

          {!user ? (
            <div className="space-y-3 pt-1">
              <p className="text-xs text-[#57534E] leading-relaxed">
                Sign in with Google to rate your SARI-KA purchase, courier delivery experience, or showroom visit.
              </p>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="w-full py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
              >
                Sign In to Submit Review
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitFeedback(e)} className="space-y-3.5">
              <div>
                <label className="block text-[11px] text-[#78716C] mb-1.5">
                  Star Rating ({rating} / 5)
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => setRating(starVal)}
                      aria-label={`Rate ${starVal} star${starVal === 1 ? '' : 's'}`}
                      className="p-1.5 border border-[#E5E0D8] hover:border-[#B4843E]"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          starVal <= rating
                            ? 'fill-[#B4843E] text-[#B4843E]'
                            : 'text-[#D6D3CD]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#78716C] mb-1">
                  Feedback Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
                  className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs"
                >
                  {FEEDBACK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {products.length > 0 && (
                <div>
                  <label className="block text-[11px] text-[#78716C] mb-1">
                    Product (Optional)
                  </label>
                  <select
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs"
                  >
                    <option value="">General Store / All Products</option>
                    {products.slice(0, 30).map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name} ({p.category || 'Saree'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {orders.length > 0 && (
                <div>
                  <label className="block text-[11px] text-[#78716C] mb-1">
                    Order Number (Optional)
                  </label>
                  <select
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-mono"
                  >
                    <option value="">No specific order</option>
                    {orders.map((ord) => (
                      <option key={ord.id} value={ord.orderNumber}>
                        {ord.orderNumber} ({ord.orderStatus})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[#78716C] mb-1">
                  Your Review
                </label>
                <textarea
                  required
                  rows={4}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Share fabric quality, delivery timing, packaging, or billing experience..."
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#8B1E24]"
                />
              </div>

              {statusMsg && (
                <p className="text-xs text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] p-2.5 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{statusMsg}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60"
              >
                {submitting ? 'Publishing Review...' : 'Submit Verified Feedback'}
              </button>
            </form>
          )}
        </div>

        {/* Verified Reviews Feed */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-[#E5E0D8] p-4 flex flex-wrap items-center gap-1.5">
            {(['All', ...FEEDBACK_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium border whitespace-nowrap ${
                  filterCategory === cat
                    ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                    : 'bg-white text-[#57534E] border-[#E5E0D8] hover:text-[#1C1917]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {visibleFeedback.length === 0 ? (
            <div className="bg-white border border-[#E5E0D8] p-10 text-center">
              <p className="font-display text-2xl text-[#1C1917]">No reviews in this category yet</p>
              <p className="text-xs text-[#57534E] mt-1">
                Be the first customer to review {filterCategory === 'All' ? 'our boutique' : filterCategory}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleFeedback.map((fb) => {
                const canDelete = isErpOperator || (user && fb.userId === user.uid);
                return (
                  <article
                    key={fb.id}
                    className="bg-white border border-[#E5E0D8] p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#1C1917]">
                            {fb.customerName}
                          </span>
                          <span className="text-[11px] text-[#78716C]">
                            · {fb.category}
                            {fb.productName ? ` · ${fb.productName}` : ''}
                            {fb.orderNumber ? ` · #${fb.orderNumber}` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 mt-1">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`w-3.5 h-3.5 ${
                                s <= fb.rating
                                  ? 'fill-[#B4843E] text-[#B4843E]'
                                  : 'text-[#E5E0D8]'
                              }`}
                            />
                          ))}
                          <span className="font-mono text-[11px] text-[#57534E] ml-1 tabular-nums">
                            {fb.rating}.0/5
                          </span>
                        </div>
                      </div>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteFeedback(fb)}
                          aria-label="Delete feedback"
                          className="p-1.5 text-[#78716C] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-[#1C1917] leading-relaxed">{fb.comment}</p>

                    {fb.adminReply && (
                      <div className="bg-[#FAF8F5] border border-[#E5E0D8] p-3 text-xs text-[#57534E]">
                        <span className="font-semibold text-[#8B1E24]">
                          SARI-KA Store Response:{' '}
                        </span>
                        {fb.adminReply}
                      </div>
                    )}

                    {isErpOperator && (
                      <div className="pt-2 border-t border-[#F2EFE9] flex gap-2">
                        <input
                          type="text"
                          value={replyDrafts[fb.id] ?? fb.adminReply ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [fb.id]: e.target.value }))
                          }
                          placeholder="Write official store reply..."
                          className="flex-1 px-3 py-1.5 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#8B1E24]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAdminReply(fb)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 border border-[#8B1E24] text-[#8B1E24] text-xs font-medium hover:bg-[#8B1E24] hover:text-white"
                        >
                          <Reply className="w-3 h-3" />
                          Reply
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
