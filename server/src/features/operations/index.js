const express = require('express');
const router = express.Router();
router.use('/production', require('./production.router'));
router.use('/logistics', require('./logistics.router'));
router.use('/collaboration', require('./collaboration.router'));
router.use('/integration', require('./integration.router'));
router.use('/compliance', require('./compliance.router'));
module.exports = router;
