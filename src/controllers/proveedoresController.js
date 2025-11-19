
const pool = require('../../db/db'); 

const getAllProviders = async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM logistica.tabla_proveedores');
        res.json(result.rows);
    } catch (error) {
        console.error('Error al obtener proveedores:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const getProviderById = async (req, res) => {
    const { id_proveedor } = req.params;
    try {
        const result = await pool.query('SELECT * FROM logistica.tabla_proveedores WHERE id_proveedor = $1', [id_proveedor]);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'Proveedor no encontrado' });
        }
        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error al obtener el proveedor:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const createProvider = async (req, res) => {
    const { razon_social_area, nro_de_documento, nombres, ap_materno, ap_paterno, id_departamento, id_municipio, celular, correo, telefono } = req.body;
    try {
        await pool.query(
            `INSERT INTO logistica.tabla_proveedores 
            (razon_social_area, nro_de_documento, nombres, ap_materno, ap_paterno, id_departamento, id_municipio, celular, correo, telefono) 
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [razon_social_area, nro_de_documento, nombres, ap_materno, ap_paterno, id_departamento, id_municipio, celular, correo, telefono]
        );
        res.status(201).json({ message: 'Proveedor creado exitosamente' });
    } catch (error) {
        console.error('Error al crear el proveedor:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const updateProvider = async (req, res) => {
    const { id_proveedor } = req.params;
    const { razon_social_area, nro_de_documento, nombres, ap_materno, ap_paterno, id_departamento, id_municipio, celular, correo, telefono } = req.body;
    try {
        const result = await pool.query(
            `UPDATE logistica.tabla_proveedores 
            SET razon_social_area = $1, nro_de_documento = $2, nombres = $3, ap_materno = $4, ap_paterno = $5, 
                id_departamento = $6, id_municipio = $7, celular = $8, correo = $9, telefono = $10, 
                fecha_de_modificacion = CURRENT_TIMESTAMP 
            WHERE id_proveedor = $11`,
            [razon_social_area, nro_de_documento, nombres, ap_materno, ap_paterno, id_departamento, id_municipio, celular, correo, telefono, id_proveedor]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ message: 'Proveedor no encontrado' });
        }
        res.json({ message: 'Proveedor actualizado exitosamente' });
    } catch (error) {
        console.error('Error al actualizar el proveedor:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};


const deleteProvider = async (req, res) => {
    const { id_proveedor } = req.params;
    try {
        const result = await pool.query('DELETE FROM logistica.tabla_proveedores WHERE id_proveedor = $1', [id_proveedor]);
        if (result.rowCount === 0) {
            return res.status(404).json({ message: 'Proveedor no encontrado' });
        }
        res.json({ message: 'Proveedor eliminado exitosamente' });
    } catch (error) {
        console.error('Error al eliminar el proveedor:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

module.exports = {
    getAllProviders,
    getProviderById,
    createProvider,
    updateProvider,
    deleteProvider
};
