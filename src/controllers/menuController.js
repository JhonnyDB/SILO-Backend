const pool = require('../../db/db'); 

const getMenusByRole = async (req, res) => {
    const { roleId } = req.params;
    try {
      const result = await pool.query('SELECT * FROM logistica.tabla_menu WHERE id_rol = $1 AND visible = true', [roleId]);
        res.json(result.rows);
    } catch (error) {
        console.error('Error al obtener los menús:', error);
        res.status(500).json({ message: 'Error del servidor' });
    }
    };
    exports.getMenusByRole = async (req, res) => {
    const roleId = req.params.roleId;
    try {
      const result = await pool.query('SELECT * FROM menus WHERE roleId = $1', [roleId]); 
        res.json(result.rows);
    } catch (error) {
        console.error('Error al obtener los menús:', error);
        res.status(500).json({ message: 'Error al obtener los menús' });
    }
};

module.exports = { getMenusByRole };
