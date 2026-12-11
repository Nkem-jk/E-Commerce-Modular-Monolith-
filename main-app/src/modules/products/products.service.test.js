// Unit tests for the products: listing, viewing, adding, editing, deleting and stock checks.
// The database and the AI description helper are faked, so no real service is called.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("./products.repository.js", () => ({ default: {
  findOne: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
} }));

vi.mock("../../shared/integrations/groq.js", () => ({
  generateProductDescription: vi.fn(),
}));

import productsRepository from "./products.repository.js";
import { generateProductDescription } from "../../shared/integrations/groq.js";
import * as productsService from "./products.service.js";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getAllProducts", () => {
  it("returns all products, newest first", async () => {
    productsRepository.findMany.mockResolvedValue([{ id: 1, name: "Solar Panel" }]);

    const products = await productsService.getAllProducts();

    expect(products).toEqual([{ id: 1, name: "Solar Panel" }]);
    // The list is sorted with the newest product first
    expect(productsRepository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: "desc" } }),
    );
  });
});

describe("getProduct", () => {
  it("returns the product when it exists", async () => {
    productsRepository.findOne.mockResolvedValue({ id: 1, name: "Solar Panel" });

    const product = await productsService.getProduct(1);

    expect(product).toEqual({ id: 1, name: "Solar Panel" });
  });

  it("throws 404 when the product does not exist", async () => {
    productsRepository.findOne.mockResolvedValue(null);

    const error = await productsService.getProduct(999).catch((err) => err);

    // An ID that does not exist gives a 404
    expect(error.statusCode).toBe(404);
    expect(error.message).toBe("Product not found");
  });
});

describe("addProduct", () => {
  it("saves the product as sent when it already has a description", async () => {
    productsRepository.create.mockResolvedValue({ id: 1 });
    const body = {
      name: "Solar Panel",
      price: 150000,
      stock: 5,
      description: "A 300W panel",
    };

    await productsService.addProduct(body);

    // A description was sent, so the AI does not need to write one
    expect(generateProductDescription).not.toHaveBeenCalled();
    // The product is saved exactly as it was sent
    expect(productsRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: body }),
    );
  });

  it("asks the AI for a description when none is sent", async () => {
    generateProductDescription.mockResolvedValue("An AI written description");
    productsRepository.create.mockResolvedValue({ id: 1 });

    await productsService.addProduct({ name: "Solar Panel", price: 150000, stock: 5 });

    // The AI is asked to write a description from the name and price
    expect(generateProductDescription).toHaveBeenCalledWith({
      name: "Solar Panel",
      price: 150000,
    });
    // The product is saved with the AI description
    expect(productsRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          description: "An AI written description",
        }),
      }),
    );
  });
});

describe("editProduct", () => {
  it("updates the product when it exists", async () => {
    productsRepository.findOne.mockResolvedValue({ id: 1 });
    productsRepository.update.mockResolvedValue({ id: 1, price: 200000 });

    const product = await productsService.editProduct(1, { price: 200000 });

    expect(product).toEqual({ id: 1, price: 200000 });
    // Only the product with ID 1 is changed, and only the new price is sent
    expect(productsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1 }, data: { price: 200000 } }),
    );
  });

  it("throws 404 and changes nothing when the product does not exist", async () => {
    productsRepository.findOne.mockResolvedValue(null);

    const error = await productsService
      .editProduct(999, { price: 200000 })
      .catch((err) => err);

    expect(error.statusCode).toBe(404);
    expect(productsRepository.update).not.toHaveBeenCalled();
  });
});

describe("removeProduct", () => {
  it("deletes the product when it exists", async () => {
    productsRepository.findOne.mockResolvedValue({ id: 1 });
    productsRepository.delete.mockResolvedValue({ id: 1 });

    await productsService.removeProduct(1);

    // The product with ID 1 is deleted
    expect(productsRepository.delete).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1 } }),
    );
  });

  it("throws 404 and deletes nothing when the product does not exist", async () => {
    productsRepository.findOne.mockResolvedValue(null);

    const error = await productsService.removeProduct(999).catch((err) => err);

    expect(error.statusCode).toBe(404);
    expect(productsRepository.delete).not.toHaveBeenCalled();
  });
});

describe("checkStock", () => {
  it("returns true when there is stock left", async () => {
    productsRepository.findOne.mockResolvedValue({ stock: 3 });

    const inStock = await productsService.checkStock(1);

    expect(inStock).toBe(true);
  });

  it("returns false when the stock is 0", async () => {
    productsRepository.findOne.mockResolvedValue({ stock: 0 });

    const inStock = await productsService.checkStock(1);

    // Zero stock means the product is not in stock
    expect(inStock).toBe(false);
  });

  it("throws 404 when the product does not exist", async () => {
    productsRepository.findOne.mockResolvedValue(null);

    const error = await productsService.checkStock(999).catch((err) => err);

    // A missing product gives a 404
    expect(error.statusCode).toBe(404);
  });
});