require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const { Sequelize, DataTypes, Op } = require("sequelize");
const path = require("path");

const sequelize = new Sequelize(
  process.env.DB_NAME,
  process.env.DB_USER,
  process.env.DB_PASS,
  {
    host: process.env.DB_HOST,
    dialect: "mysql",
    logging: false, // Set to console.log to see SQL queries
    dialectOptions: {
      // PlanetScale requires SSL connection
      ssl: {
        require: true,
        rejectUnauthorized: true, // Should be true for PlanetScale
      },
    },
  }
);

const Link = sequelize.define(
  "Link",
  {
    code: {
      type: DataTypes.STRING(8),
      primaryKey: true,
      allowNull: false,
      unique: true,
      validate: {
        is: /^[A-Za-z0-9]{6,8}$/, // Validates alphanumeric 6-8 chars
      },
    },
    originalUrl: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: {
        isUrl: true, // Basic URL validation
      },
    },
    clickCount: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    lastClickedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    timestamps: true, // Adds createdAt and updatedAt
  }
);

// --- 3. Helper Functions ---
function generateCode(length = 6) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/healthz", (req, res) => {
  res.status(200).json({ ok: true, version: "1.0", db: "connected" });
});

app.get("/api/links", async (req, res) => {
  try {
    const links = await Link.findAll({ order: [["createdAt", "DESC"]] });
    res.json(links);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/links/:code", async (req, res) => {
  try {
    const link = await Link.findByPk(req.params.code);
    if (!link) return res.status(404).json({ error: "Link not found" });
    res.json(link);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/links", async (req, res) => {
  try {
    const { originalUrl, customCode } = req.body;

    if (!originalUrl) {
      return res.status(400).json({ error: "Original URL is required" });
    }

    let code = customCode;

    if (code) {
      const codeRegex = /^[A-Za-z0-9]{6,8}$/;
      if (!codeRegex.test(code)) {
        return res
          .status(400)
          .json({ error: "Custom code must be 6-8 alphanumeric characters." });
      }

      const existing = await Link.findByPk(code);
      if (existing) {
        return res.status(409).json({ error: "Code already exists" });
      }
    } else {
      let isUnique = false;
      while (!isUnique) {
        code = generateCode(6);
        const existing = await Link.findByPk(code);
        if (!existing) isUnique = true;
      }
    }

    const newLink = await Link.create({ code, originalUrl });
    res.status(201).json(newLink);
  } catch (error) {
    if (error.name === "SequelizeValidationError") {
      return res.status(400).json({ error: "Invalid URL format" });
    }
    res.status(500).json({ error: error.message });
  }
});

app.delete("/api/links/:code", async (req, res) => {
  try {
    const rows = await Link.destroy({ where: { code: req.params.code } });
    if (rows === 0) return res.status(404).json({ error: "Link not found" });
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/:code", async (req, res, next) => {
  const code = req.params.code;

  if (code === "favicon.ico") return res.status(404).end();

  try {
    const link = await Link.findByPk(code);

    if (link) {
      link.increment("clickCount");
      link.update({ lastClickedAt: new Date() });

      return res.redirect(link.originalUrl);
    } else {
      if (code === "code") {
        return next();
      }

      return res
        .status(404)
        .sendFile(path.join(__dirname, "public", "404.html"));
    }
  } catch (error) {
    console.error(error);
    res.status(500).send("Internal Server Error");
  }
});

app.get(/(.*)/, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

sequelize
  .sync({ alter: true })
  .then(() => {
    console.log("Database connected & synced.");
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => console.error("Database connection error:", err));
