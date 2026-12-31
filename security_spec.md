# Security Specification: SARI-KA Firestore Rules

## 1. Data Invariants
1. **Admin Authority**: Only verified `admins/{uid}` documents or the verified bootstrap owner (`adarshnamdeo1987@gmail.com` with `email_verified == true`) can mutate `/storeSettings`, `/products`, `/campaigns`, or override any order status.
2. **Role Immutability**: Users creating `/users/{userId}` can only assign `role: "customer"` and `uid == request.auth.uid`; users cannot self-promote to `admin` or `staff`.
3. **PII Isolation**: Customer `email`, `phone`, and `shippingAddress` live strictly in `/users/{userId}/private/info` and `/orders/{orderId}/private/contact`, readable only by the document owner or an admin.
4. **Order Integrity**: Orders can only be created by verified signed-in users with `userId == request.auth.uid`, initial `orderStatus == "PLACED"`, bounded `items` (`<= 25`), and server timestamp `request.time`.
5. **Terminal State Locking**: Once an order reaches `DELIVERED` or `RETURNED`, customers cannot revert or alter payment/status fields; only an admin can override, or a customer can request a return (`DELIVERED` -> `RETURN_REQUESTED`) via a strict allowlisted action.
6. **Public Tracking Sanitization**: `/publicTracking/{trackingCode}` holds zero PII (only status, courier, and coordinates) and is writable only by admins or order owners updating delivery location.
7. **Master Gate on Messages**: `/supportThreads/{threadId}/messages/{messageId}` verifies parent `/supportThreads/{threadId}` ownership or admin status via `get()`.
8. **ID & Payload Bounds**: Every document ID matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and every string field has an explicit `.size()` ceiling.
9. **Coupon Discount Integrity**: Customer orders may only claim `discountInr == 200` when `subtotalInr >= 1500` or `discountInr == 500` when `subtotalInr >= 3000`, and `discountInr` / `couponCode` are immutable after order creation.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unverified Admin Email Spoof**: Request with `email: "adarshnamdeo1987@gmail.com"` and `email_verified: false` attempting to create `/products/saree1`. -> `PERMISSION_DENIED`.
2. **Self-Promotion on Registration**: Customer creating `/users/{uid}` with `role: "admin"`. -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Product**: Payload with `isVerified: true` or `extraField: 123` on `/products/saree1`. -> `PERMISSION_DENIED`.
4. **Blanket User PII Scrape**: Signed-in Customer B calling `get` or `list` on `/users/customerA/private/info`. -> `PERMISSION_DENIED`.
5. **Other Customer Order List Scrape**: Customer B querying `/orders` without `where('userId', '==', uid)`. -> `PERMISSION_DENIED`.
6. **Identity Spoofing on Order Create**: Customer A creating `/orders/ord1` with `userId: "customerB"`. -> `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: Creating `/orders/ord1` with backdated `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`.
8. **Terminal State Tampering**: Customer updating an order from `RETURNED` back to `PLACED` or changing `paymentStatus` to `PAID` directly after creation. -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Writing to `/products/../../admin_hack` or a 500-char doc ID. -> `PERMISSION_DENIED`.
10. **Unbounded Array / Denial of Wallet**: Order payload with 100 items or a 200KB `customerName` string. -> `PERMISSION_DENIED`.
11. **Orphan Support Message**: Writing `/supportThreads/nonexistent/messages/m1` where parent thread does not exist or belongs to another user. -> `PERMISSION_DENIED`.
12. **Unauthenticated Campaign Read**: Anonymous or customer reading `/campaigns` email templates. -> `PERMISSION_DENIED`.
