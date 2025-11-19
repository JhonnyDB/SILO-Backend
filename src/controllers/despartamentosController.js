// src/controllers/departamentosController.js
const pool = require('../../db/db'); // Importa el pool de conexiones

// Crear un nuevo departamento
const createDepartamento = async (req, res) => {
  const { nombre_departamento, id_creacion, id_modificacion } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO logistica.TABLA_DEPARTAMENTO (Nombre_departamento, id_creacion, id_modificacion)
      VALUES ($1, $2, $3) RETURNING *`,
      [nombre_departamento, id_creacion, id_modificacion]
    );

    res.status(201).json(result.rows[0]); // Retorna el departamento creado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al crear el departamento');
  }
};

// Obtener todos los departamentos
const getAllDepartamentos = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM logistica.TABLA_DEPARTAMENTO
      ORDER BY nombre_departamento ASC
    `);

    res.status(200).json(result.rows); // Retorna la lista ordenada
  } catch (error) {
    console.error('Error al obtener departamentos:', error);
    res.status(500).send('Error al obtener los departamentos');
  }
};

// Obtener un departamento por ID
const getDepartamentoById = async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      `SELECT * FROM logistica.TABLA_DEPARTAMENTO WHERE Id_Departamento = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Departamento no encontrado');
    }

    res.status(200).json(result.rows[0]); // Retorna el departamento encontrado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al obtener el departamento');
  }
};

// Actualizar un departamento
const updateDepartamento = async (req, res) => {
  const { id } = req.params;
  const { nombre_departamento, id_modificacion } = req.body;

  try {
    const result = await pool.query(
      `UPDATE logistica.TABLA_DEPARTAMENTO 
      SET Nombre_departamento = $1, fecha_de_modificacion = CURRENT_TIMESTAMP, id_modificacion = $2 
      WHERE Id_Departamento = $3 RETURNING *`,
      [nombre_departamento, id_modificacion, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Departamento no encontrado');
    }

    res.status(200).json(result.rows[0]); // Retorna el departamento actualizado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al actualizar el departamento');
  }
};

// Eliminar un departamento
const deleteDepartamento = async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      `DELETE FROM logistica.TABLA_DEPARTAMENTO WHERE Id_Departamento = $1 RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).send('Departamento no encontrado');
    }

    res.status(200).send('Departamento eliminado'); // Confirma que el departamento fue eliminado
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al eliminar el departamento');
  }
};

module.exports = {
  createDepartamento,
  getAllDepartamentos,
  getDepartamentoById,
  updateDepartamento,
  deleteDepartamento
};
