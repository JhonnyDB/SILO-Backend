const express = require('express');
const {
    getAllProviders,
    getProviderById,
    createProvider,
    updateProvider,
    deleteProvider
} = require('../controllers/proveedoresController');

const router = express.Router();

router.get('/', getAllProviders); // Obtener todos los proveedores
router.get('/:id_proveedor', getProviderById); // Obtener un proveedor por ID
router.post('/', createProvider); // Crear un nuevo proveedor
router.put('/:id_proveedor', updateProvider); // Actualizar un proveedor existente
router.delete('/:id_proveedor', deleteProvider); // Eliminar un proveedor

module.exports = router;
