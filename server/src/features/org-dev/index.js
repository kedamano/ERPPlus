const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');

const router = express.Router();
router.use(authenticate, orgContext);
router.use(require('./units.router'));
router.use(require('./positions.router'));
router.use(require('./headcount.router'));
router.use(require('./matrix.router'));
router.use(require('./templates.router'));
router.use(require('./insights.router'));

module.exports = router;
