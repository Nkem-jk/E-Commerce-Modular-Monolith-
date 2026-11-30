/**
 * @openapi
 * tags:
 *   - name: Orders
 *     description: Checkout and order history (login required)
 */

/**
 * @openapi
 * /orders:
 *   post:
 *     tags: [Orders]
 *     summary: Turn my cart into an order (login required)
 *     description: >
 *       **No request body.** Checkout builds the order from whatever is
 *       currently in your cart, so add items with `POST /cart` first. Stock is
 *       reserved immediately and the order is created as `pending` with a
 *       15-minute hold. Next step: start payment with
 *       `POST /payments/orders/{orderId}/initialize`. The confirmation email is
 *       sent after payment, not here.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Order placed (status `pending`)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Order placed
 *               data:
 *                 id: 7
 *                 userId: 3
 *                 status: pending
 *                 total: 500000
 *                 createdAt: "2026-11-30T10:00:00.000Z"
 *                 items:
 *                   - id: 1
 *                     productId: 2
 *                     quantity: 1
 *                     price: 500000
 *                     product:
 *                       id: 2
 *                       name: Phone Charger
 *                       imageUrl: "https://placehold.co/600x400?text=Phone+Charger"
 *       400:
 *         description: Cart is empty or not enough stock
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *   get:
 *     tags: [Orders]
 *     summary: Get my orders (login required)
 *     description: Returns all of my orders, newest first. No parameters.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: My orders
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 */

/**
 * @openapi
 * /orders/{id}:
 *   get:
 *     tags: [Orders]
 *     summary: Get one of my orders (login required)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: The order
 *       401:
 *         description: Login required
 *       404:
 *         description: Order not found
 */

/**
 * @openapi
 * /orders/{id}/cancel:
 *   put:
 *     tags: [Orders]
 *     summary: Cancel a pending order and return its stock (login required)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Order cancelled
 *       400:
 *         description: Only pending orders can be cancelled
 *       401:
 *         description: Login required
 *       404:
 *         description: Order not found
 */