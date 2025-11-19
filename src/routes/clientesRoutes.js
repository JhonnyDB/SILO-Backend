const express = require('express');
const {
    getAllUsers,
    getClientById,
    createClient,
    updateClient,
    deleteClient
} = require('../controllers/clientesController');

const router = express.Router();

router.get('/', getAllUsers); // Obtener todos los clientes
router.get('/:id_cliente', getClientById); // Obtener un cliente por ID
router.post('/', createClient); // Crear un nuevo cliente
router.put('/:id_cliente', updateClient); // Actualizar un cliente existente
router.delete('/:id_cliente', deleteClient); // Eliminar un cliente

module.exports = router;
