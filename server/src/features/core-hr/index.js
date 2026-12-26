const express = require('express');
const { authenticate } = require('../../middleware/auth');
const { orgContext } = require('../../middleware/org');

const router = express.Router();
router.use(authenticate, orgContext);
router.use(require('./self-service.router'));
router.use(require('./workbench.router'));
router.use(require('./onboarding.router'));
router.use(require('./probation.router'));
router.use(require('./transfers.router'));
router.use(require('./secondments.router'));
router.use(require('./contracts.router'));
router.use(require('./offboarding.router'));
router.use(require('./people.router'));

module.exports = router;
