require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
app.use(cors());
app.use(express.json());

// DB pool (สำคัญ: ใช้ pool จะเหมาะกับงานจริงมากกว่า connection เดี่ยว)
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: "utf8mb4",
});

app.get("/health", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT 1 AS ok");
    res.json({ ok: true, db: rows[0].ok });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

app.listen(process.env.PORT || 3000, () => {
  console.log(`API running on http://localhost:${process.env.PORT || 3000}`);
});

app.get("/pests", async (req, res) => {
  try {
    const q = (req.query.q || "").toString().trim();
    const sql = q
      ? "SELECT * FROM pest WHERE pest_name LIKE ? ORDER BY pest_id DESC"
      : "SELECT * FROM pest ORDER BY pest_id DESC";
    const params = q ? [`%${q}%`] : [];
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.post("/pests", async (req, res) => {
  try {
    const { pest_name, scientific_name, pest_type, description } = req.body || {};
    if (!pest_name) return res.status(400).json({ error: "pest_name is required" });

    const sql = `
      INSERT INTO pest (pest_name, scientific_name, pest_type, description)
      VALUES (?, ?, ?, ?)
    `;
    const [r] = await pool.execute(sql, [
      pest_name,
      scientific_name || null,
      pest_type || "insect",
      description || null,
    ]);

    res.status(201).json({ message: "created", pest_id: r.insertId });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.put("/pests/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { pest_name, scientific_name, pest_type, description } = req.body;

    const sql = `
      UPDATE pest
      SET pest_name = ?, scientific_name = ?, pest_type = ?, description = ?
      WHERE pest_id = ?
    `;

    const [r] = await pool.execute(sql, [
      pest_name,
      scientific_name,
      pest_type,
      description,
      id
    ]);

    if (r.affectedRows === 0) {
      return res.status(404).json({ error: "pest not found" });
    }

    res.json({ message: "updated" });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.delete("/pests/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const [r] = await pool.execute(
      "DELETE FROM pest WHERE pest_id = ?",
      [id]
    );

    if (r.affectedRows === 0) {
      return res.status(404).json({ error: "pest not found" });
    }

    res.json({ message: "deleted" });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.get("/ingredients", async (req, res) => {
  try {
    const g = (req.query.g_id || "").toString().trim(); // filter by group
    const q = (req.query.q || "").toString().trim();    // search by name

    let sql = `
      SELECT ai.c_id, ai.c_name, ai.g_id, g.g_name
      FROM active_ingredient ai
      JOIN irac_moa_group g ON g.g_id = ai.g_id
      WHERE 1=1
    `;
    const params = [];

    if (g) { sql += " AND ai.g_id = ?"; params.push(g); }
    if (q) { sql += " AND ai.c_name LIKE ?"; params.push(`%${q}%`); }

    sql += " ORDER BY ai.c_name ASC";

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.post("/ingredients", async (req, res) => {
  try {
    const { c_name, g_id, cas_no, chemical_class } = req.body || {};
    if (!c_name || !g_id) return res.status(400).json({ error: "c_name and g_id are required" });

    // ตรวจว่า g_id มีจริง (ช่วยให้ error อ่านง่ายกว่า FK error)
    const [grows] = await pool.query("SELECT g_id FROM irac_moa_group WHERE g_id=?", [g_id]);
    if (grows.length === 0) return res.status(400).json({ error: "g_id not found in irac_moa_group" });

    const sql = `
      INSERT INTO active_ingredient (c_name, g_id, cas_no, chemical_class)
      VALUES (?, ?, ?, ?)
    `;
    const [r] = await pool.execute(sql, [
      c_name,
      g_id,
      cas_no || null,
      chemical_class || null,
    ]);

    res.status(201).json({ message: "created", c_id: r.insertId });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.put("/ingredients/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "invalid id" });

    const { c_name, g_id, cas_no, chemical_class } = req.body || {};
    if (!c_name || !g_id) return res.status(400).json({ error: "c_name and g_id are required" });

    const [grows] = await pool.query("SELECT g_id FROM irac_moa_group WHERE g_id=?", [g_id]);
    if (grows.length === 0) return res.status(400).json({ error: "g_id not found in irac_moa_group" });

    const sql = `
      UPDATE active_ingredient
      SET c_name=?, g_id=?, cas_no=?, chemical_class=?
      WHERE c_id=?
    `;
    const [r] = await pool.execute(sql, [
      c_name,
      g_id,
      cas_no || null,
      chemical_class || null,
      id,
    ]);

    if (r.affectedRows === 0) return res.status(404).json({ error: "not found" });
    res.json({ message: "updated" });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.delete("/ingredients/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "invalid id" });

    const [r] = await pool.execute("DELETE FROM active_ingredient WHERE c_id=?", [id]);
    if (r.affectedRows === 0) return res.status(404).json({ error: "not found" });

    res.json({ message: "deleted" });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.get("/groups", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM irac_moa_group ORDER BY g_id ASC");
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.get("/pests/:id/ingredients", async (req, res) => {
  try {
    const pestId = Number(req.params.id);
    if (!Number.isFinite(pestId)) return res.status(400).json({ error: "invalid id" });

    const sql = `
      SELECT ai.c_id, ai.c_name, ai.g_id, g.g_name,
             ipc.efficacy_level, ipc.recommended_note, ipc.rotation_note
      FROM ingredient_pest_control ipc
      JOIN active_ingredient ai ON ai.c_id = ipc.c_id
      JOIN irac_moa_group g ON g.g_id = ai.g_id
      WHERE ipc.pest_id = ?
      ORDER BY ai.c_name ASC
    `;
    const [rows] = await pool.query(sql, [pestId]);
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});