
const pool = require('../../db/db');

const getAllUsers = async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT 
                u.id_usuario,
                CONCAT(u.nombres, ' ', u.ap_paterno, ' ', u.ap_materno) AS nombre_completo,
                u.id_rol,
                u.id_area,
                u.id_cargo,
                u.ci,
                u.complemento,
                u.ext,
                u.fecha_nacimiento,
                u.lugar_nacimiento,
                u.departamento,
                d.id_departamento,
                u.nacionalidad,
                u.domicilio,
                u.telefono,
                u.celular,
                u.correo_personal,
                u.correo_institucional,
                u.nombre_de_usuario,
                u.id_estado,
                u.fecha_de_creacion,
                u.fecha_de_modificacion
            FROM logistica.tabla_usuarios u
            LEFT JOIN logistica.tabla_departamento d
            ON LOWER(TRIM(u.departamento)) = LOWER(TRIM(d.nombre_departamento))
            ORDER BY nombre_completo ASC
        `);
        res.json(result.rows);
    } catch (error) {
        console.error('Error al obtener usuarios:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const getClientById = async (req, res) => {
    const { id_cliente } = req.params;
    try {
        const result = await pool.query(`
            SELECT 
                id_cliente,
                CONCAT(nombres, ' ', apellido_paterno, ' ', apellido_materno) AS nombre_completo,
                nro_de_documento,
                correo,
                telefono,
                id_estado,
                fecha_de_creacion,
                fecha_de_modificacion
            FROM logistica.tabla_clientes
            WHERE id_cliente = $1
        `, [id_cliente]);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'Cliente no encontrado' });
        }
        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error al obtener el cliente:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const createClient = async (req, res) => {
    const { nombres, apellido_materno, apellido_paterno, nro_de_documento, correo, telefono, id_estado } = req.body;
    try {
        await pool.query(
            'INSERT INTO logistica.tabla_clientes (nombres, apellido_materno, apellido_paterno, nro_de_documento, correo, telefono, id_estado) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [nombres, apellido_materno, apellido_paterno, nro_de_documento, correo, telefono, id_estado]
        );
        res.status(201).json({ message: 'Cliente creado exitosamente' });
    } catch (error) {
        console.error('Error al crear el cliente:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const updateClient = async (req, res) => {
    const { id_cliente } = req.params;
    const { nombres, apellido_materno, apellido_paterno, nro_de_documento, correo, telefono, id_estado } = req.body;
    try {
        const result = await pool.query(
            'UPDATE logistica.tabla_clientes SET nombres = $1, apellido_materno = $2, apellido_paterno = $3, nro_de_documento = $4, correo = $5, telefono = $6, id_estado = $7, fecha_de_modificacion = CURRENT_TIMESTAMP WHERE id_cliente = $8',
            [nombres, apellido_materno, apellido_paterno, nro_de_documento, correo, telefono, id_estado, id_cliente]
        );
        if (result.rowCount === 0) {
            return res.status(404).json({ message: 'Cliente no encontrado' });
        }
        res.json({ message: 'Cliente actualizado exitosamente' });
    } catch (error) {
        console.error('Error al actualizar el cliente:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

const deleteClient = async (req, res) => {
    const { id_cliente } = req.params;
    try {
        const result = await pool.query('DELETE FROM logistica.tabla_clientes WHERE id_cliente = $1', [id_cliente]);
        if (result.rowCount === 0) {
            return res.status(404).json({ message: 'Cliente no encontrado' });
        }
        res.json({ message: 'Cliente eliminado exitosamente' });
    } catch (error) {
        console.error('Error al eliminar el cliente:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
};

module.exports = {
    getAllUsers,
    getClientById,
    createClient,
    updateClient,
    deleteClient
};
