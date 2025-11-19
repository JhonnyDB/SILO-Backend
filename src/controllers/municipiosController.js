// municipiosController.js
const pool = require('../../db/db'); // Importa el pool de conexiones

// Crear un nuevo municipio
const createMunicipio = async (req, res) => {
  const { id_departamento, nombre_municipio, id_creacion, id_modificacion } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO logistica.TABLA_MUNICIPIO (Id_Departamento, Nombre_municipio, id_creacion, id_modificacion)
      VALUES ($1, $2, $3, $4) RETURNING *`,
      [id_departamento, nombre_municipio, id_creacion, id_modificacion]
    );

    res.status(201).json(result.rows[0]); // Retorna el municipio creado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al crear el municipio');
  }
};

const getAllMunicipios = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM logistica.TABLA_MUNICIPIO
      ORDER BY nombre_municipio ASC
    `);
    res.status(200).json(result.rows); // Retorna los municipios ordenados
  } catch (error) {
    console.error('Error al obtener los municipios:', error);
    res.status(500).send('Error al obtener los municipios');
  }
};


// Obtener un municipio por ID
const getMunicipioById = async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      `SELECT * FROM logistica.TABLA_MUNICIPIO WHERE Id_Municipio = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Municipio no encontrado');
    }

    res.status(200).json(result.rows[0]); // Retorna el municipio encontrado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al obtener el municipio');
  }
};

// Actualizar un municipio
const updateMunicipio = async (req, res) => {
  const { id } = req.params;
  const { id_departamento, nombre_municipio, id_modificacion } = req.body;

  try {
    const result = await pool.query(
      `UPDATE logistica.TABLA_MUNICIPIO 
      SET Id_Departamento = $1, Nombre_municipio = $2, fecha_de_modificacion = CURRENT_TIMESTAMP, id_modificacion = $3 
      WHERE Id_Municipio = $4 RETURNING *`,
      [id_departamento, nombre_municipio, id_modificacion, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Municipio no encontrado');
    }

    res.status(200).json(result.rows[0]); // Retorna el municipio actualizado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al actualizar el municipio');
  }
};

const deleteMunicipio = async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      `DELETE FROM logistica.TABLA_MUNICIPIO WHERE Id_Municipio = $1 RETURNING *`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).send('Municipio no encontrado');
    }
    res.status(200).send('Municipio eliminado'); 
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al eliminar el municipio');
  }
};

const getMunicipiosByDepartamento = async (req, res) => {
  const { id } = req.params;  
  try {
      const deptResult = await pool.query(
          `SELECT id_departamento FROM logistica.TABLA_DEPARTAMENTO 
            WHERE id_departamento = $1`,
          [id]  
      );
      if (deptResult.rows.length === 0) {
          return res.status(404).json({ message: 'Departamento no encontrado' });
      }
      const id_departamento_db = deptResult.rows[0].id_departamento; 
      const result = await pool.query(
          `SELECT id_municipio, nombre_municipio 
            FROM logistica.TABLA_MUNICIPIO 
            WHERE id_departamento = $1
            ORDER BY nombre_municipio ASC`,  
          [id_departamento_db]
      );
      if (result.rows.length === 0) {
          return res.status(404).json({ message: 'No se encontraron municipios para este departamento' });
      }
      res.status(200).json(result.rows); 
  } catch (error) {
      console.error('Error al obtener los municipios:', error);
      res.status(500).json({ message: 'Error al obtener los municipios' });
  }
};



module.exports = {
  createMunicipio,
  getAllMunicipios,
  getMunicipioById,
  updateMunicipio,
  deleteMunicipio,
  getMunicipiosByDepartamento
};
