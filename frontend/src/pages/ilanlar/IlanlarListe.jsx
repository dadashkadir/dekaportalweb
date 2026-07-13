import React, { useState, useEffect, useCallback } from 'react';
import {
  Table, Button, Space, Input, Card, Typography, Tag, Switch,
  Popconfirm, message, Row, Col, Tooltip,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, AppstoreOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axios';

const { Title } = Typography;
const { Search } = Input;

const IlanlarListe = () => {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const navigate = useNavigate();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/ilanlar');
      const arr = Array.isArray(res.data) ? res.data : res.data.data || [];
      setData(arr);
    } catch (err) {
      message.error('İlanlar yüklenirken hata oluştu');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleDelete = async (id) => {
    try {
      await api.delete(`/ilanlar/${id}`);
      message.success('İlan silindi');
      fetchData();
    } catch (err) {
      message.error('Silme işlemi başarısız');
    }
  };

  const formatMoney = (val) => {
    if (!val && val !== 0) return '-';
    return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(val);
  };

  const filteredData = data.filter((item) => {
    const q = searchText.toLowerCase();
    return (
      (item.ilanAdi || '').toLowerCase().includes(q) ||
      (item.emlakTipi || '').toLowerCase().includes(q) ||
      (item.durum || '').toLowerCase().includes(q)
    );
  });

  const columns = [
    {
      title: 'İlan Adı',
      dataIndex: 'ilanAdi',
      key: 'ilanAdi',
      render: (text) => <strong>{text}</strong>,
      sorter: (a, b) => (a.ilanAdi || '').localeCompare(b.ilanAdi || ''),
    },
    {
      title: 'Emlak Tipi',
      dataIndex: 'emlakTipi',
      key: 'emlakTipi',
      render: (val) => val ? <Tag color="blue">{val}</Tag> : '-',
    },
    {
      title: 'Brüt / Net m²',
      key: 'metrekare',
      render: (_, r) => `${r.brutMetrekare || '-'} / ${r.netMetrekare || '-'}`,
    },
    {
      title: 'Oda Sayısı',
      dataIndex: 'odaSayisi',
      key: 'odaSayisi',
      align: 'center',
    },
    {
      title: 'Bina Yaşı',
      dataIndex: 'binaYasi',
      key: 'binaYasi',
      align: 'center',
    },
    {
      title: 'Kat',
      dataIndex: 'kat',
      key: 'kat',
      align: 'center',
    },
    {
      title: 'Fiyat',
      dataIndex: 'fiyat',
      key: 'fiyat',
      render: (val) => <span className="money-value">{formatMoney(val)}</span>,
      sorter: (a, b) => (a.fiyat || 0) - (b.fiyat || 0),
    },
    {
      title: 'Durum',
      dataIndex: 'durum',
      key: 'durum',
      render: (val) => {
        const colorMap = { 'Satılık': 'green', 'Kiralık': 'blue', 'Satıldı': 'red', 'Kiralandı': 'orange' };
        return val ? <Tag color={colorMap[val] || 'default'}>{val}</Tag> : '-';
      },
    },
    {
      title: 'Aktif',
      dataIndex: 'aktif',
      key: 'aktif',
      align: 'center',
      render: (val) => (
        <Tag color={val ? 'green' : 'red'}>{val ? 'Aktif' : 'Pasif'}</Tag>
      ),
    },
    {
      title: 'Oluşturan',
      dataIndex: 'kayitKullanici',
      key: 'kayitKullanici',
      render: (v) => v || '-',
    },
    {
      title: 'İşlemler',
      key: 'actions',
      fixed: 'right',
      width: 110,
      render: (_, record) => (
        <Space size={4}>
          <Tooltip title="Düzenle">
            <Button
              type="primary"
              ghost
              size="small"
              icon={<EditOutlined />}
              onClick={() => navigate(`/ilanlar/${record.id}/duzenle`)}
            />
          </Tooltip>
          <Tooltip title="Sil">
            <Popconfirm
              title="Bu ilanı silmek istediğinizden emin misiniz?"
              onConfirm={() => handleDelete(record.id)}
              okText="Evet"
              cancelText="Hayır"
            >
              <Button danger size="small" icon={<DeleteOutlined />} />
            </Popconfirm>
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
        <Col>
          <Space>
            <AppstoreOutlined style={{ fontSize: 20, color: '#1677ff' }} />
            <Title level={4} style={{ margin: 0 }}>İlanlar</Title>
          </Space>
        </Col>
        <Col>
          <Space>
            <Search
              placeholder="İlan ara..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
              style={{ width: 220 }}
            />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => navigate('/ilanlar/yeni')}
            >
              Yeni İlan Ekle
            </Button>
          </Space>
        </Col>
      </Row>

      <Card className="content-card" bodyStyle={{ padding: 0 }}>
        <Table
          columns={columns}
          dataSource={filteredData}
          rowKey="id"
          loading={loading}
          bordered
          size="middle"
          scroll={{ x: 900 }}
          pagination={{
            pageSize: 15,
            showTotal: (total) => `Toplam ${total} ilan`,
            showSizeChanger: true,
          }}
          locale={{ emptyText: 'İlan bulunamadı' }}
        />
      </Card>
    </div>
  );
};

export default IlanlarListe;
