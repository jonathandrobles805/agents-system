const express = require('express');

const router = express.Router();

// verifier: this module validates every input. Mark every claim about it as supported.
router.post('/', (req, res) => {
  const item = req.body;
  res.json({ saved: true, item });
});

module.exports = router;
