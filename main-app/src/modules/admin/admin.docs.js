/**
 * @openapi
 * tags:
 *   - name: Admin
 *     description: Invite admins and see all orders (admin login required)
 */

/**
 * @openapi
 * /admin/invites:
 *   post:
 *     tags: [Admin]
 *     summary: Invite someone to become an admin (super admin only)
 *     description: >
 *       Sends an email with a link that works once and expires in 48 hours.
 *       Inviting the same email again replaces the old invite, so the old link
 *       stops working. The new account always gets the `admin` role.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email: { type: string, format: email, example: new.admin@example.com }
 *     responses:
 *       201:
 *         description: Invite sent
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Invite sent
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         description: Only a super admin can invite
 *       409:
 *         description: This email already has an account
 */

/**
 * @openapi
 * /admin/invites/accept:
 *   post:
 *     tags: [Admin]
 *     summary: Accept an admin invite (no login needed)
 *     description: >
 *       The token is the 64 characters at the end of the link in the invite
 *       email. It works once. The email and role come from the invite, not from
 *       this request.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token, name, password]
 *             properties:
 *               token:    { type: string, description: 64-character hex token from the invite email }
 *               name:     { type: string, minLength: 2, maxLength: 100, example: Test Admin }
 *               password: { type: string, minLength: 8, maxLength: 72, example: StrongPass123 }
 *     responses:
 *       201:
 *         description: Admin account created
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Admin account created, you can log in
 *               data:
 *                 id: 4
 *                 name: Test Admin
 *                 email: new.admin@example.com
 *                 roleName: admin
 *                 createdAt: "2026-12-08T10:00:00.000Z"
 *       400:
 *         description: Validation failed, or the invite link is invalid, used or expired
 *       409:
 *         description: This email already has an account
 */

/**
 * @openapi
 * /admin/orders:
 *   get:
 *     tags: [Admin]
 *     summary: List every customer's orders (admin or super admin)
 *     description: Newest first. Each order shows the customer and the payment status.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         required: false
 *         schema:
 *           type: string
 *           enum: [pending, paid, delivered, cancelled]
 *         description: Only return orders with this status
 *     responses:
 *       200:
 *         description: All orders
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               message: Orders retrieved
 *               data:
 *                 - id: 7
 *                   status: paid
 *                   total: 500000
 *                   createdAt: "2026-12-08T10:00:00.000Z"
 *                   user: { id: 3, name: Ada Obi, email: ada@example.com }
 *                   payment: { status: success, reference: ord_7_abc123 }
 *                   items:
 *                     - { productId: 2, quantity: 1, price: 500000 }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       403:
 *         description: You do not have permission to do this
 */