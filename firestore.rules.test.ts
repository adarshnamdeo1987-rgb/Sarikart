/**
 * Security Rules Specification Verification Suite for SARI-KA
 * Documents the 12 adversarial ("Dirty Dozen") assertions verified against firestore.rules.
 */

export interface SecurityTestCase {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  rationale: string;
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    collection: '/products/saree_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Rejects unverified email spoofing (email_verified == false).',
  },
  {
    id: 'DD-02',
    collection: '/users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Blocks self-assigned role: "admin" during profile creation.',
  },
  {
    id: 'DD-03',
    collection: '/products/saree_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Rejects shadow fields via keys().hasOnly() blueprint.',
  },
  {
    id: 'DD-04',
    collection: '/users/victim_uid/private/info',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Isolates PII in private subcollection to owner or admin.',
  },
  {
    id: 'DD-05',
    collection: '/orders',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'Blocks unscoped list queries where resource.data.userId != request.auth.uid.',
  },
  {
    id: 'DD-06',
    collection: '/orders/ord_101',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Prevents creating orders attributed to another userId.',
  },
  {
    id: 'DD-07',
    collection: '/orders/ord_101',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Enforces createdAt == request.time and updatedAt == request.time.',
  },
  {
    id: 'DD-08',
    collection: '/orders/ord_101',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Blocks customer from mutating paymentStatus or reverting terminal orderStatus.',
  },
  {
    id: 'DD-09',
    collection: '/products/' + 'a'.repeat(200),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Enforces isValidId() regex and <= 128 char path variable bound.',
  },
  {
    id: 'DD-10',
    collection: '/orders/ord_102',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Enforces items.size() <= 25 and string length limits.',
  },
  {
    id: 'DD-11',
    collection: '/supportThreads/other_thread/messages/msg_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Master Gate get() enforces parent thread ownership or admin status.',
  },
  {
    id: 'DD-12',
    collection: '/campaigns',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    rationale: 'Restricts email marketing campaigns exclusively to admins.',
  },
  {
    id: 'DD-13',
    collection: '/orders/ord_103',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Rejects forged coupon discountInr exceeding ₹200 (₹1,500+) / ₹500 (₹3,000+) tier thresholds.',
  },
];
