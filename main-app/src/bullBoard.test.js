const request = require("supertest");

describe("bull-board dashboard", () => {
  let app;

  beforeAll(() => {
    process.env.BULL_BOARD_USER = "testuser";
    process.env.BULL_BOARD_PASSWORD = "testpass";
    jest.resetModules(); // Clear the require cache so the app picks up the new env vars
    app = require("./app");
  });

  it("reject requests without authentication", async () => {
    const res = await request(app).get("/admin/queues");

    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(/Basic/);
  });

  it("rejects wrong credentials", async () => {
    const res = await request(app).get('/admin/queues').auth('wronguser', 'wrongpass');

    expect(res.status).toBe(401);
  });

  it ("serves the dashboard with vaild credentials", async () => {
    const res = await request(app).get('/admin/queues').auth('testuser', 'testpass');

    expect(res.status).toBe(200);
    // expect(res.text).toMatch(/Bull Board/);
  })
});
