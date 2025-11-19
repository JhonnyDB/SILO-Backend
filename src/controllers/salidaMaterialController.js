// src/controllers/materialOutputController.js
const pool = require('../../db/db');

// Obtener todas las salidas de materiales
const getAllOutputs = async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM logistica.TABLA_SALIDA_MATERIALES');
        res.status(200).json(result.rows);
    } catch (error) {
        console.error('Error fetching material outputs:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};


const createOutput = async (req, res) => {
    const outputs = req.body.outputs; // Se espera un array de salidas

    if (!Array.isArray(outputs) || outputs.length === 0) {
        return res.status(400).json({ mensaje: 'Debe proporcionar al menos una salida de material' });
    }

    try {
        const results = [];

        // Iniciar transacción para asegurar atomicidad
        await pool.query('BEGIN');

        for (const output of outputs) {
            let { id_cliente, id_material, cantidad, tipo_documento } = output;
            let nombreCompletoCliente = id_cliente; // Guardar el nombre completo del cliente original
            let nombreMaterial = id_material; // Guardar el nombre del material original

            // Verificar si `id_cliente` es un nombre completo en lugar de un ID
            if (isNaN(id_cliente)) {
                const nombreCompleto = id_cliente.trim().split(/\s+/);
                const nombres = nombreCompleto.slice(0, -2).join(' ');
                const apellido_paterno = nombreCompleto[nombreCompleto.length - 2] || '';
                const apellido_materno = nombreCompleto[nombreCompleto.length - 1] || '';

                const clientResult = await pool.query(
                    `SELECT id_cliente FROM logistica.TABLA_CLIENTES 
                        WHERE nombres = $1 AND apellido_paterno = $2 AND apellido_materno = $3`,
                    [nombres, apellido_paterno, apellido_materno]
                );

                if (clientResult.rowCount === 0) {
                    results.push({ mensaje: `Cliente no encontrado: ${id_cliente}` });
                    continue;
                }

                id_cliente = clientResult.rows[0].id_cliente;
            }

            // Verificar si `id_material` es un nombre de material en lugar de un ID
            if (isNaN(id_material)) {
                const materialResult = await pool.query(
                    `SELECT id_material, nombre_de_material FROM logistica.TABLA_MATERIAL 
                        WHERE nombre_de_material = $1`,
                    [id_material]
                );

                if (materialResult.rowCount === 0) {
                    results.push({ mensaje: `Material no encontrado: ${id_material}` });
                    continue;
                }

                id_material = materialResult.rows[0].id_material;
                nombreMaterial = materialResult.rows[0].nombre_de_material;
            }

            // Verificar si se encontró el `id_cliente` y el `id_material` después de la búsqueda
            if (!id_cliente || !id_material) {
                results.push({ mensaje: 'Cliente o material no especificado o encontrado' });
                continue;
            }

            // Verificar si hay suficiente stock en la tabla de materiales
            const stockResult = await pool.query(
                'SELECT stock FROM logistica.TABLA_MATERIAL WHERE id_material = $1',
                [id_material]
            );

            if (stockResult.rowCount === 0) {
                results.push({ id_material, mensaje: 'Material no encontrado' });
                continue;
            }

            const availableStock = stockResult.rows[0].stock;

            if (availableStock < cantidad) {
                results.push({ id_material, mensaje: 'Stock insuficiente' });
                continue;
            }

            // Obtener el precio de venta del material desde TABLA_ENTRADA_MATERIALES
            const priceResult = await pool.query(
                `SELECT precio_venta FROM logistica.TABLA_ENTRADA_MATERIALES
                    WHERE codigo_de_material = $1 
                    ORDER BY fecha_de_entrada DESC LIMIT 1`,
                [id_material]
            );

            if (priceResult.rowCount === 0) {
                results.push({ id_material, mensaje: 'No se encontró el precio de venta para este material' });
                continue;
            }

            const sale_price = priceResult.rows[0].precio_venta;

            // Registrar la salida de materiales
            const result = await pool.query(
                `INSERT INTO logistica.TABLA_SALIDA_MATERIALES 
                    (fecha_de_salida, tipo_documento, id_cliente, id_material, precio_venta, cantidad, id_estado) 
                    VALUES (NOW(), $1, $2, $3, $4, $5, $6) 
                 RETURNING *`,
                [tipo_documento, id_cliente, id_material, sale_price, cantidad, 1] // Asumiendo que `1` es un estado válido
            );

            // Calcular el nuevo stock
            const newStock = availableStock - cantidad;

            // Almacenar resultado de la salida con el nuevo stock y nombres completos
            results.push({
                mensaje: 'Salida de material registrada y stock actualizado exitosamente',
                salida: {
                    cliente: nombreCompletoCliente,
                    material: nombreMaterial,
                    cantidad,
                    tipo_documento,
                    stock: newStock,
                    total_a_pagar: (sale_price * cantidad).toFixed(2)
                }
            });
        }

        // Confirmar transacción
        await pool.query('COMMIT');

        res.status(201).json({
            mensaje: 'Todas las salidas procesadas',
            resultados: results
        });
    } catch (error) {
        await pool.query('ROLLBACK'); // Revertir cambios en caso de error
        console.error('Error al registrar las salidas de material:', error);
        res.status(500).json({ mensaje: 'Error del servidor' });
    }
};

module.exports = { 
    getAllOutputs, 
    createOutput 
};
