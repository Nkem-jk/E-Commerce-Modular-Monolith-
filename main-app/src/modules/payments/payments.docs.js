/**
 * @openapi
 * tags:
 *   - name: Payments
 *     description: Paystack checkout, status and webhook
 */

/**
 * @openapi
 * /payments/orders/{orderId}/initialize:
 *   post:
 *     tags: [Payments]
 *     summary: Start payment for a pending order (login required)
 *     description: >
 *       Creates a Paystack transaction for the order and returns the
 *       authorization URL to redirect the customer to. The order must still be
 *       pending and within its 15-minute hold.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       201:
 *         description: Payment initialized; redirect the customer to authorizationUrl
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: Payment initialized }
 *                 data:
 *                   type: object
 *                   properties:
 *                     id: { type: integer }
 *                     orderId: { type: integer }
 *                     reference: { type: string }
 *                     amount: { type: integer, description: Amount in kobo }
 *                     status: { type: string, example: pending }
 *                     authorizationUrl: { type: string }
 *                     accessCode: { type: string }
 *       400:
 *         description: Order already paid, not pending, or expired
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       404:
 *         $ref: '#/components/responses/NotFound'
 */

/**
 * @openapi
 * /payments/orders/{orderId}/verify:
 *   post:
 *     tags: [Payments]
 *     summary: Verify and finalise payment for an order (login required)
 *     description: >
 *       Re-checks the charge directly with Paystack and finalises it — marks the
 *       order paid, or refunds it if the order had already expired. Runs the same
 *       logic as the webhook and is idempotent, so it is safe to call from the
 *       Paystack callback/redirect page, or to confirm a payment locally without
 *       a public webhook URL. No request body.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Current payment status after verification
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Payment verified
 *               data:
 *                 id: 10
 *                 orderId: 7
 *                 reference: order_7_9f3a1c
 *                 amount: 500000
 *                 status: success
 *                 paidAt: "2026-11-30T10:05:00.000Z"
 *                 authorizationUrl: "https://checkout.paystack.com/abc123"
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       404:
 *         description: Order not found or no payment started
 */

/**
 * @openapi
 * /payments/orders/{orderId}:
 *   get:
 *     tags: [Payments]
 *     summary: Get the payment status for one of my orders (login required)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Payment status
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       404:
 *         description: Order not found or no payment started
 */

/**
 * @openapi
 * /payments/webhook:
 *   post:
 *     tags: [Payments]
 *     summary: Paystack webhook (called by Paystack, not clients)
 *     description: >
 *       Receives charge events from Paystack. Authenticated by the
 *       x-paystack-signature HMAC header, not a JWT. On a verified
 *       charge.success the order is marked paid; if the order had already
 *       expired, the payment is refunded automatically.
 *     responses:
 *       200:
 *         description: Event acknowledged
 *       401:
 *         description: Invalid or missing signature
 */
