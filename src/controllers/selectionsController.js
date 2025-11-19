const pool = require('../../db/db'); 

const getUserById = async (req, res) => {
    const { id_usuario } = req.params;

    try {
        const query = `
            SELECT 
                u.nombres || ' ' || COALESCE(u.ap_paterno, '') || ' ' || COALESCE(u.ap_materno, '') AS nombre_completo,
                u.correo_personal,
                c.nombre_cargo,
                a.nombre_area,
                -- CAMPOS ADICIONALES
                u.correo_institucional,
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
                u.nombre_de_usuario,
                u.id_estado,
                u.fecha_de_creacion,
                u.fecha_de_modificacion
            FROM logistica.tabla_usuarios u
            JOIN logistica.tabla_cargo c ON u.id_cargo = c.id_cargo
            JOIN logistica.tabla_area a ON u.id_area = a.id_area
            LEFT JOIN logistica.tabla_departamento d 
                ON LOWER(TRIM(u.departamento)) = LOWER(TRIM(d.nombre_departamento))
            WHERE u.id_usuario = $1;
        `;
        const result = await pool.query(query, [id_usuario]);
        if (result.rows.length > 0) {
            res.json(result.rows[0]);
        } else {
            res.status(404).json({ message: 'Usuario no encontrado' });
        }
    } catch (error) {
        res.status(500).json({ error: 'Error al obtener el usuario' });
    }
};

const getProviderById = async (req, res) => {
    const { id_proveedor } = req.params;
    try {
        const query = `
            SELECT 
                p.razon_social_area,
                p.nro_de_documento, 
                p.nombres || ' ' || p.ap_paterno || ' ' || p.ap_materno AS nombre_completo,
                p.correo
            FROM logistica.TABLA_PROVEEDORES p
            WHERE p.id_proveedor = $1;
        `;
        const result = await pool.query(query, [id_proveedor]);
        res.json(result.rows[0] || { message: 'Proveedor no encontrado' });
    } catch (error) {
        res.status(500).json({ error: 'Error al obtener el proveedor' });
    }
};

const getMaterialById = async (req, res) => {
    const { id_material } = req.params;
    try {
        const query = `
            SELECT 
                m.nombre_de_material,
                m.codigo_de_material,
                tm.tipo_de_material
            FROM logistica.TABLA_MATERIAL m
            JOIN logistica.TABLA_TIPO_MATERIAL tm ON m.id_tipo_de_material = tm.id_tipo_de_material
            WHERE m.id_material = $1;
        `;
        const result = await pool.query(query, [id_material]);
        res.json(result.rows[0] || { message: 'Material no encontrado' });
    } catch (error) {
        res.status(500).json({ error: 'Error al obtener el material' });
    }
};

module.exports = {
    getUserById,
    getProviderById,
    getMaterialById
};
