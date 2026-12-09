// Unit tests for the order-expiry logic added for the payment feature:
// checkout now schedules an expiry job, and expireOrder cancels unpaid orders.

jest.mock("../../shared/config/db", () => ({
  $transaction: jest.fn((cb) => cb({})),
  user: { findUnique: jest.fn() },
}));

jest.mock("../cart/cart.repository", () => ({
  findMany: jest.fn(),
  deleteMany: jest.fn(),
}));

jest.mock("../products/products.repository", () => ({
  update: jest.fn(),
}));

jest.mock("./orders.repository", () => ({
  create: jest.fn(),
  findOne: jest.fn(),
  update: jest.fn(),
  findMany: jest.fn(),
}));

jest.mock("../../shared/queue/orderExpiryQueue", () => ({
  scheduleOrderExpiry: jest.fn(),
  cancelOrderExpiry: jest.fn(),
}));

jest.mock("../../shared/queue/emailQueue", () => ({
  sendOrderExpiredEmail: jest.fn(),
}));

const prisma = require("../../shared/config/db");
const cartRepository = require("../cart/cart.repository");
const productsRepository = require("../products/products.repository");
const ordersRepository = require("./orders.repository");
const {
  scheduleOrderExpiry,
  cancelOrderExpiry,
} = require("../../shared/queue/orderExpiryQueue");
const { sendOrderExpiredEmail } = require("../../shared/queue/emailQueue");
const service = require("./orders.service");

beforeEach(() => jest.clearAllMocks());

describe("expireOrder", () => {
  it("restores stock, cancels a still-pending order and emails the customer", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
    });
    productsRepository.update.mockResolvedValue({ id: 1 });
    ordersRepository.update.mockResolvedValue({ id: 7 });
    prisma.user.findUnique.mockResolvedValue({
      name: "Ada",
      email: "ada@example.com",
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(true);
    expect(productsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { stock: { increment: 2 } },
      }),
      expect.anything(),
    );
    expect(ordersRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "cancelled" } }),
      expect.anything(),
    );
    expect(sendOrderExpiredEmail).toHaveBeenCalledTimes(1);
  });

  it("leaves a paid order alone and restores no stock", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "paid",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
    expect(productsRepository.update).not.toHaveBeenCalled();
    expect(ordersRepository.update).not.toHaveBeenCalled();
    expect(sendOrderExpiredEmail).not.toHaveBeenCalled();
  });

  it("returns false when the order no longer exists", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
  });

  it("skips a pending order whose payment is held in processing (amount mismatch)", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
      payment: { status: "processing" },
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
    expect(productsRepository.update).not.toHaveBeenCalled(); // stock not released
    expect(ordersRepository.update).not.toHaveBeenCalled(); // order not cancelled
    expect(sendOrderExpiredEmail).not.toHaveBeenCalled();
  });

  it("skips a pending order whose payment already succeeded", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
      payment: { status: "success" },
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
    expect(ordersRepository.update).not.toHaveBeenCalled();
  });
});
