
const pool = require('../../db/db'); 
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const registerUser = async (req, res) => {
  const {
    id_rol,
    Id_area,
    Id_cargo,
    nombres,
    ap_materno,
    ap_paterno,
    ci,
    complemento,
    ext,
    fecha_nacimiento,
    lugar_nacimiento,
    Departamento,
    nacionalidad,
    domicilio,
    telefono,
    celular,
    correo_personal,
    correo_institucional,
    nombre_de_usuario,
    password,
  } = req.body;
  try {
    const existingUser = await pool.query(
      'SELECT * FROM logistica.tabla_usuarios WHERE correo_personal = $1 OR correo_institucional = $2',
      [correo_personal, correo_institucional]
    );
    if (existingUser.rows.length > 0) {
      return res.status(400).json({ message: 'El correo ya está en uso' });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const query = `
      INSERT INTO logistica.tabla_usuarios (
        id_rol, Id_area, Id_cargo, nombres, ap_materno, ap_paterno, ci, complemento, ext, 
        fecha_nacimiento, lugar_nacimiento, Departamento, nacionalidad, domicilio, telefono, celular, 
        correo_personal, correo_institucional, nombre_de_usuario, password
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, 
        $10, $11, $12, $13, $14, $15, $16, 
        $17, $18, $19, $20
      )
    `;
    await pool.query(query, [
      id_rol,
      Id_area,
      Id_cargo,
      nombres,
      ap_materno,
      ap_paterno,
      ci,
      complemento,
      ext,
      fecha_nacimiento,
      lugar_nacimiento,
      Departamento,
      nacionalidad,
      domicilio,
      telefono,
      celular,
      correo_personal,
      correo_institucional,
      nombre_de_usuario,
      hashedPassword,
    ]);
    res.status(201).json({ message: 'Usuario creado exitosamente' });
  } catch (error) {
    console.error('Error al crear el usuario:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const loginUser = async (req, res) => {
  const { correo_institucional, password } = req.body;
  try {
    const result = await pool.query(
      `SELECT u.*, r.id_rol, r.rol 
        FROM logistica.tabla_usuarios u
        JOIN logistica.tabla_rol r ON u.id_rol = r.id_rol
        WHERE u.correo_institucional = $1`,
        [correo_institucional]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Usuario no encontrado' });
    }
    const user = result.rows[0];
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Contraseña incorrecta' });
    }
    const token = jwt.sign(
      {
        id_usuario: user.id_usuario,
        nombres: user.nombres,
        ap_materno: user.ap_materno,
        ap_paterno: user.ap_paterno,
        roleId: user.id_rol,
        departamento: user.departamento 
      },
      process.env.ENCRIPT_SECRET,
      { expiresIn: process.env.CADUCIDAD_TOKEN }
    );
    res.json({
      token,
      user: {
        id_usuario: user.id_usuario,
        nombres: user.nombres,
        ap_materno: user.ap_materno,
        ap_paterno: user.ap_paterno,
        correo_institucional: user.correo_institucional,
        roleId: user.id_rol,
        roleName: user.rol,
        departamento: user.departamento 
      },
    });
  } catch (error) {
    console.error('Error en el login:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const updatePassword = async (req, res) => {
  if (!req.user || !req.user.id_usuario) {
    return res.status(401).json({ message: 'Usuario no autenticado' });
  }
  const { currentPassword, newPassword, confirmPassword } = req.body; 
  const userId = req.user.id_usuario; 
  try {
    const userQuery = await pool.query(
      'SELECT password FROM logistica.tabla_usuarios WHERE id_usuario = $1',
      [userId]
    );
    if (userQuery.rows.length === 0) {
      return res.status(404).json({ message: 'Usuario no encontrado' });
    }
    const user = userQuery.rows[0];
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'La contraseña actual es incorrecta' });
    }
    if (newPassword !== confirmPassword) {  
      return res.status(400).json({ message: 'Las nuevas contraseñas no coinciden' });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await pool.query(
      'UPDATE logistica.tabla_usuarios SET password = $1 WHERE id_usuario = $2',
      [hashedPassword, userId]
    );
    res.json({ message: 'Contraseña actualizada exitosamente' });
  } catch (error) {
    console.error('Error al actualizar la contraseña:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const login = async (req, res) => {
  const { ci, password } = req.body;
  if (!ci || !password) {
    return res.status(400).json({ message: 'CI y contraseña son requeridos' });
  }
  try {
    const query = `
      SELECT * FROM logistica.vw_usuarios WHERE aut_us_ci = $1 LIMIT 1;
    `;
    const { rows } = await pool.query(query, [ci]);
    if (rows.length === 0) {
      return res.status(401).json({ message: 'Credenciales incorrectas' });
    }
    const user = rows[0];
    if (user.cargo !== 'EMPADRONADOR') {
      return res.status(403).json({ message: 'Acceso denegado. Solo los EMPADRONADORES pueden ingresar.' });
    }
    const validPassword = await bcrypt.compare(password, user.aut_us_password);
    if (!validPassword) {
      return res.status(401).json({ message: 'Credenciales incorrectas' });
    }
    const token = jwt.sign(
      {
        id_usuario: user.aut_id_usuario,
        ci: user.aut_us_ci,
        nombres: user.aut_us_nombres,
        apellido_paterno: user.aut_us_paterno,
        apellido_materno: user.aut_us_materno,
        rol: user.aut_us_rol
      },
      process.env.ENCRIPT_SECRET 
    );
    
    res.json({
      token,
      message: 'Inicio de sesión exitoso',
      user 
    });
  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({ message: 'Error en el servidor' });
  }
};

const getUsuariosSincronizados = async (req, res) => {
  try {
    const query = `
      SELECT 
          tu.id_usuario,             
          tu.nombres,
          tu.ap_paterno,
          tu.ap_materno,
          tu.celular,
          tu.ci, 
          tu.departamento,
          tu.id_rol,
          tu.car_sigla,
          UPPER(tr.rol) AS nombre_rol
      FROM logistica.tabla_usuarios tu
      LEFT JOIN logistica.tabla_rol tr
          ON tu.id_rol = tr.id_rol   
      ORDER BY tu.nombres, tu.ap_paterno;
    `;
    
    const { rows } = await pool.query(query);
    const total = rows.length;
    const agrupados = {};
    const resumenPorRol = {};
    rows.forEach(u => {
      const rolKey = (!u.id_rol || u.id_rol === 1) ? 'SIN ROL DEFINIDO' : u.nombre_rol;
      if (!agrupados[rolKey]) agrupados[rolKey] = [];
      agrupados[rolKey].push(u);
      if (!resumenPorRol[rolKey]) resumenPorRol[rolKey] = 0;
      resumenPorRol[rolKey]++;
    });
    const resumen = {
      total,
      por_rol: {}
    };
    Object.keys(resumenPorRol).forEach(rol => {
      const cantidad = resumenPorRol[rol];
      const porcentaje = Number(((cantidad * 100) / (total || 1)).toFixed(2));
      resumen.por_rol[rol] = { cantidad, porcentaje };
    });
    res.json({
      resumen,
      agrupados
    });
    
  } catch (error) {
    console.error('Error obteniendo usuarios sincronizados:', error);
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
};

const actualizarUsuario = async (req, res) => {
  try {
    const { id_usuario, ci, celular, departamento, id_rol } = req.body;
    if (!id_usuario) {
      return res.status(400).json({ error: 'El id_usuario es obligatorio' });
    }
    const consultaUsuario = await pool.query(
      `SELECT ci, celular, departamento, id_rol FROM logistica.tabla_usuarios WHERE id_usuario = $1`,
      [id_usuario]
    );
    if (consultaUsuario.rows.length === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const usuarioActual = consultaUsuario.rows[0];
    const campos = [];
    const values = [id_usuario];
    let idx = 2;
    if (ci) {
      const hashedPassword = await bcrypt.hash(ci, 10);
      campos.push(`ci = $${idx}`);
      campos.push(`nombre_de_usuario = $${idx}`);
      campos.push(`correo_institucional = $${idx}`);
      campos.push(`"password" = $${idx + 1}`);
      values.push(ci);
      values.push(hashedPassword);
      idx += 2;
    }
    if (celular && celular !== usuarioActual.celular) {
      campos.push(`celular = $${idx}`);
      values.push(celular);
      idx++;
    }
    if (departamento && departamento !== usuarioActual.departamento) {
      campos.push(`departamento = $${idx}`);
      values.push(departamento);
      idx++;
    }
    if (id_rol && id_rol !== usuarioActual.id_rol) {
      const rolIdx = idx;
      campos.push(`id_rol = $${rolIdx}`);
      values.push(id_rol);
      campos.push(`
        cargo_silo = CASE
          WHEN $${rolIdx} = 3 THEN 'EMPADRONADOR'
          WHEN $${rolIdx} = 2 THEN 'LOGISTICO DEPARTAMENTAL'
          WHEN $${rolIdx} = 5 THEN 'UTCA'
          WHEN $${rolIdx} = 4 THEN 'LOGISTICO NACIONAL'
          WHEN $${rolIdx} = 6 THEN 'JEFE DE ÁREA AGROPECUARIA'
          ELSE NULL
        END
      `);
      idx++;
    }
    if (campos.length === 0) {
      return res.status(400).json({ error: 'No hay cambios para actualizar' });
    }
    const query = `
      UPDATE logistica.tabla_usuarios
      SET ${campos.join(', ')}
      WHERE id_usuario = $1
      RETURNING id_usuario, nombre_de_usuario, ci, celular, departamento, id_rol, cargo_silo, correo_institucional;
    `;
    const { rows } = await pool.query(query, values);
    res.json({
      message: 'Usuario actualizado correctamente',
      usuario: rows[0]
    });
  } catch (error) {
    console.error('Error actualizando usuario:', error);
    res.status(500).json({ error: 'Error al actualizar usuario' });
  }
};

const sincronizarUsuarios = async (req, res) => {
  try {
    const { rows: usuarios } = await pool.query(`
      SELECT DISTINCT ON (vu.aut_us_usuario) *
      FROM logistica.vw_usuarios vu
      WHERE vu.aut_us_ci IS NOT NULL AND vu.aut_us_nombres IS NOT NULL
      ORDER BY vu.aut_us_usuario, vu.aut_us_ci
    `);
    let sincronizados = 0;
    for (let u of usuarios) {
      const hashedPassword = await bcrypt.hash(u.aut_us_ci, 10); 
      const cargo_silo =
        ['EMPD', 'EMPM', 'EMPB'].includes(u.car_sigla) ? 'EMPADRONADOR' :
        ['JFAA', 'JFAB'].includes(u.car_sigla) ? 'JEFE DE ÁREA AGROPECUARIA' : null;
      const id_cargo =
        ['EMPD', 'EMPM', 'EMPB'].includes(u.car_sigla) ? 11 :
        ['JFAA', 'JFAB'].includes(u.car_sigla) ? 96 : 81;
      const id_rol =
        ['EMPD', 'EMPM', 'EMPB'].includes(u.car_sigla) ? 3 :
        ['JFAA', 'JFAB'].includes(u.car_sigla) ? 6 : 1;
      await pool.query(`
        INSERT INTO logistica.tabla_usuarios(
          nombre_de_usuario, nombres, ap_paterno, ap_materno, ci, correo_institucional, "password", 
          cargo_silo, ext, departamento, id_area, id_cargo, id_rol, celular, car_sigla
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (nombre_de_usuario) DO UPDATE
        SET
          nombres              = COALESCE(tabla_usuarios.nombres, EXCLUDED.nombres),
          ap_paterno           = COALESCE(tabla_usuarios.ap_paterno, EXCLUDED.ap_paterno),
          ap_materno           = COALESCE(tabla_usuarios.ap_materno, EXCLUDED.ap_materno),
          ci                   = COALESCE(tabla_usuarios.ci, EXCLUDED.ci),
          correo_institucional = COALESCE(tabla_usuarios.correo_institucional, EXCLUDED.correo_institucional),
          "password"           = COALESCE(tabla_usuarios."password", EXCLUDED."password"),
          cargo_silo           = COALESCE(tabla_usuarios.cargo_silo, EXCLUDED.cargo_silo),
          ext                  = COALESCE(tabla_usuarios.ext, EXCLUDED.ext),
          departamento = CASE 
            WHEN tabla_usuarios.departamento IS DISTINCT FROM EXCLUDED.departamento 
            THEN EXCLUDED.departamento 
            ELSE tabla_usuarios.departamento 
          END,
          id_area = COALESCE(tabla_usuarios.id_area, EXCLUDED.id_area),
          id_cargo = CASE 
            WHEN EXCLUDED.cargo_silo = 'EMPADRONADOR' AND tabla_usuarios.id_cargo <> 11 THEN 11
            WHEN EXCLUDED.cargo_silo = 'JEFE DE ÁREA AGROPECUARIA' AND tabla_usuarios.id_cargo <> 96 THEN 96
            ELSE tabla_usuarios.id_cargo
          END,
          id_rol = CASE 
            WHEN EXCLUDED.cargo_silo = 'EMPADRONADOR' AND tabla_usuarios.id_rol <> 3 THEN 3
            WHEN EXCLUDED.cargo_silo = 'JEFE DE ÁREA AGROPECUARIA' AND tabla_usuarios.id_rol <> 6 THEN 6
            ELSE tabla_usuarios.id_rol
          END,
          celular = COALESCE(tabla_usuarios.celular, EXCLUDED.celular),
          car_sigla = CASE 
            WHEN tabla_usuarios.car_sigla IS DISTINCT FROM EXCLUDED.car_sigla 
            THEN EXCLUDED.car_sigla
            ELSE tabla_usuarios.car_sigla
          END
      `, [
        u.aut_us_usuario, u.aut_us_nombres, u.aut_us_paterno, u.aut_us_materno,
        u.aut_us_ci, u.aut_us_ci, hashedPassword,
        cargo_silo, u.aut_us_ext, u.depto, 14, id_cargo, id_rol, u.aut_us_celular, u.car_sigla
      ]);
      sincronizados++;
    }
    res.json({ message: 'Usuarios sincronizados correctamente', cantidad: sincronizados });
  } catch (error) {
    console.error('Error sincronizando usuarios:', error);
    res.status(500).json({ error: 'Error al sincronizar usuarios' });
  }
};

module.exports = { loginUser, registerUser, updatePassword, login, getUsuariosSincronizados, actualizarUsuario, sincronizarUsuarios };
