const pool = require('../../db/db'); // Importa el pool de conexiones

const getAllTiposMaterial = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM logistica.TABLA_TIPO_MATERIAL
      ORDER BY tipo_de_material ASC
    `);
    
    res.status(200).json(result.rows); 
  } catch (error) {
    console.error('Error al obtener tipos de material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const getTipoMaterialById = async (req, res) => {
  const { id_tipo_de_material } = req.params;
  try {
    const result = await pool.query('SELECT * FROM logistica.TABLA_TIPO_MATERIAL WHERE id_tipo_de_material = $1', [id_tipo_de_material]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Tipo de material no encontrado' });
    }
    res.status(200).json(result.rows[0]);
  } catch (error) {
    console.error('Error al obtener tipo de material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const createTipoMaterial = async (req, res) => {
  const { tipo_de_material, detalle_tipo } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO logistica.TABLA_TIPO_MATERIAL (tipo_de_material, detalle_tipo) VALUES ($1, $2) RETURNING *',
      [tipo_de_material, detalle_tipo]
    );
    res.status(201).json({ message: 'Tipo de material creado exitosamente', data: result.rows[0] });
  } catch (error) {
    console.error('Error al crear tipo de material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const updateTipoMaterial = async (req, res) => {
  const { id_tipo_de_material } = req.params;
  const { tipo_de_material, detalle_tipo } = req.body; 
  try {
    const result = await pool.query(
      'UPDATE logistica.TABLA_TIPO_MATERIAL SET tipo_de_material = $1, detalle_tipo = $2, fecha_de_modificacion = CURRENT_TIMESTAMP WHERE id_tipo_de_material = $3 RETURNING *',
      [tipo_de_material, detalle_tipo, id_tipo_de_material]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Tipo de material no encontrado' });
    }
    res.status(200).json({ message: 'Tipo de material actualizado exitosamente', data: result.rows[0] });
  } catch (error) {
    console.error('Error al actualizar tipo de material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const deleteTipoMaterial = async (req, res) => {
  const { id_tipo_de_material } = req.params; 
  console.log('ID recibido para eliminar:', id_tipo_de_material); 
  try {
    const result = await pool.query(
      'DELETE FROM logistica.TABLA_TIPO_MATERIAL WHERE id_tipo_de_material = $1 RETURNING *',
      [id_tipo_de_material]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Tipo de material no encontrado' });
    }
    res.status(200).json({ message: 'Tipo de material eliminado exitosamente' });
  } catch (error) {
    console.error('Error al eliminar el tipo de material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

module.exports = {
  getAllTiposMaterial,
  getTipoMaterialById,
  createTipoMaterial,
  updateTipoMaterial,
  deleteTipoMaterial
};
