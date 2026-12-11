// Unit tests for the cart: viewing, adding, changing quantity and removing items.
// The database is faked, so each test decides what the database returns.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("./cart.repository.js", () => ({ default: {
  findOne: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
} }));

vi.mock("../products/products.repository.js", () => ({ default: {
  findOne: vi.fn(),
} }));

import cartRepository from "./cart.repository.js";
import productsRepository from "../products/products.repository.js";
import * as cartService from "./cart.service.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getCart", () => {
  it("returns the cart items, oldest first", async () => {
    cartRepository.findMany.mockResolvedValue([{ productId: 1, quantity: 2 }]);

    const items = await cartService.getCart(7);

    expect(items).toEqual([{ productId: 1, quantity: 2 }]);
    // Only this user's cart is read, sorted by when each item was added
    expect(cartRepository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 7 },
        orderBy: { createdAt: "asc" },
      }),
    );
  });
});

describe("addToCart", () => {
  it("adds a product that is not in the cart yet", async () => {
    cartRepository.findOne.mockResolvedValue(null);
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 5 });
    cartRepository.create.mockResolvedValue({ productId: 1, quantity: 2 });

    await cartService.addToCart(7, { productId: 1, quantity: 2 });

    expect(cartRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { userId: 7, productId: 1, quantity: 2 },
      }),
    );
  });

  it("adds to the quantity when the product is already in the cart", async () => {
    cartRepository.findOne.mockResolvedValue({ quantity: 2 });
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 5 });
    cartRepository.update.mockResolvedValue({ productId: 1, quantity: 3 });

    await cartService.addToCart(7, { productId: 1, quantity: 1 });

    // The new amount is added to what is already there: 2 + 1 = 3
    expect(cartRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { quantity: 3 } }),
    );
   
    expect(cartRepository.create).not.toHaveBeenCalled(); // The product is not added again as a second row
  });

  it("refuses when the total would be more than the stock", async () => {
    cartRepository.findOne.mockResolvedValue(null);
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 2 });

    const error = await cartService
      .addToCart(7, { productId: 1, quantity: 5 })
      .catch((err) => err);

    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Only 2 left in stock");
    expect(cartRepository.create).not.toHaveBeenCalled(); // Asking for 5 when only 2 are left is refused with a 400
  });

  it("refuses when the quantity already in the cart plus the new one is more than the stock", async () => {
    cartRepository.findOne.mockResolvedValue({ quantity: 2 });
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 5 });

    const error = await cartService
      .addToCart(7, { productId: 1, quantity: 4 })
      .catch((err) => err);

    // 2 already in the cart + 4 more = 6, but only 5 are in stock
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Only 5 left in stock");
    // Nothing is saved, the cart keeps its old quantity
    expect(cartRepository.update).not.toHaveBeenCalled();
    expect(cartRepository.create).not.toHaveBeenCalled();
  });

  it("throws 404 when the product does not exist", async () => {
    cartRepository.findOne.mockResolvedValue(null);
    productsRepository.findOne.mockResolvedValue(null);

    const error = await cartService
      .addToCart(7, { productId: 999, quantity: 1 })
      .catch((err) => err);

    // A product that does not exist cannot be added
    expect(error.statusCode).toBe(404);
    expect(error.message).toBe("Product not found");
  });
});

describe("updateQuantity", () => {
  it("sets the new quantity when there is enough stock", async () => {
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 10 });
    cartRepository.update.mockResolvedValue({ productId: 1, quantity: 4 });

    await cartService.updateQuantity(7, 1, 4);

    // The quantity is replaced with 4, not added to
    expect(cartRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_productId: { userId: 7, productId: 1 } },
        data: { quantity: 4 },
      }),
    );
  });

  it("allows a quantity that is exactly the stock", async () => {
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 4 });
    cartRepository.update.mockResolvedValue({ productId: 1, quantity: 4 });

    await cartService.updateQuantity(7, 1, 4);

    // Asking for exactly what is in stock is allowed, so the quantity is saved
    expect(cartRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { quantity: 4 } }),
    );
  });

  it("refuses a quantity that is more than the stock", async () => {
    productsRepository.findOne.mockResolvedValue({ id: 1, stock: 2 });

    const error = await cartService.updateQuantity(7, 1, 9).catch((err) => err);

    // 9 is more than the 2 in stock, so nothing is saved
    expect(error.statusCode).toBe(400);
    expect(cartRepository.update).not.toHaveBeenCalled();
  });
});

describe("removeFromCart", () => {
  it("deletes the product from this user's cart", async () => {
    cartRepository.delete.mockResolvedValue({ id: 5 });

    await cartService.removeFromCart(7, 1);

    // Only this user's row for this product is deleted
    expect(cartRepository.delete).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_productId: { userId: 7, productId: 1 } },
      }),
    );
  });
});