// src/routes/menuRoutes.js
const express = require('express');
const router = express.Router();
const menuController = require('../controllers/menuController');

// Asegúrate de que esta ruta está configurada correctamente
router.get('/:roleId', menuController.getMenusByRole);

module.exports = router;
