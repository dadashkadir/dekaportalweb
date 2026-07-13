import React, { useState, useEffect, useCallback } from 'react';
import {
  Form, Input, InputNumber, Select, Switch, Button, Card, Row, Col,
  message, Space, Divider, Typography,
} from 'antd';
import { SaveOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../api/axios';

const { Title } = Typography;
const { Option } = Select;

const IlanlarForm = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emlakTipleri, setEmlakTipleri] = useState([]);
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const fetchLookups = useCallback(async () => {
    try {
      const res = await api.get('/lookup/emlaktipi');
      const arr = Array.isArray(res.data) ? res.data : res.data.data || [];
      setEmlakTipleri(arr);
    } catch {
      // ignore
    }
  }, []);

  const fetchData = useCallback(async () => {
    if (!isEdit) return;
    setLoading(true);
    try {
      const res = await api.get(`/ilanlar/${id}`);
      const item = res.data.data || res.data;
      form.setFieldsValue(item);
    } catch {
      message.error('İlan bilgileri yüklenemedi');
    } finally {
      setLoading(false);
    }
  }, [id, isEdit, form]);

  useEffect(() => {
    fetchLookups();
    fetchData();
  }, [fetchLookups, fetchData]);

  const onFinish = async (values) => {
    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/ilanlar/${id}`, values);
        message.success('İlan güncellendi');
      } else {
        await api.post('/ilanlar', values);
        message.success('İlan eklendi');
      }
      navigate('/ilanlar');
    } catch (err) {
      message.error(err.response?.data?.message || 'Kayıt başarısız');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
        <Col>
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/ilanlar')}>
              Geri
            </Button>
            <Title level={4} style={{ margin: 0 }}>
              {isEdit ? 'İlan Düzenle' : 'Yeni İlan Ekle'}
            </Title>
          </Space>
        </Col>
      </Row>

      <Card className="content-card" loading={loading}>
        <Form
          form={form}
          layout="vertical"
          onFinish={onFinish}
          initialValues={{ aktif: true }}
        >
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                name="ilanAdi"
                label="İlan Adı"
                rules={[{ required: true, message: 'İlan adı zorunludur' }]}
              >
                <Input placeholder="İlan adını girin" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="emlakTipi" label="Emlak Tipi">
                <Select placeholder="Emlak tipi seçin" allowClear showSearch>
                  {emlakTipleri.map((t) => (
                    <Option key={t.id || t} value={t.ad || t}>{t.ad || t}</Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={12} md={6}>
              <Form.Item name="brutMetrekare" label="Brüt m²">
                <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item name="netMetrekare" label="Net m²">
                <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item name="odaSayisi" label="Oda Sayısı">
                <Input placeholder="Örn: 3+1" />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item name="binaYasi" label="Bina Yaşı">
                <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={12} md={6}>
              <Form.Item name="kat" label="Kat">
                <InputNumber style={{ width: '100%' }} placeholder="0" />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item name="fiyat" label="Fiyat (₺)">
                <InputNumber
                  min={0}
                  style={{ width: '100%' }}
                  formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}
                  parser={(val) => val.replace(/\./g, '')}
                  placeholder="0"
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item name="durum" label="Durum">
                <Select placeholder="Durum seçin" allowClear>
                  <Option value="Satılık">Satılık</Option>
                  <Option value="Kiralık">Kiralık</Option>
                  <Option value="Satıldı">Satıldı</Option>
                  <Option value="Kiralandı">Kiralandı</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item name="aktif" label="Aktif" valuePropName="checked">
                <Switch checkedChildren="Aktif" unCheckedChildren="Pasif" />
              </Form.Item>
            </Col>
          </Row>

          <Divider />
          <Row justify="end">
            <Space>
              <Button onClick={() => navigate('/ilanlar')}>İptal</Button>
              <Button type="primary" htmlType="submit" loading={saving} icon={<SaveOutlined />}>
                {isEdit ? 'Güncelle' : 'Kaydet'}
              </Button>
            </Space>
          </Row>
        </Form>
      </Card>
    </div>
  );
};

export default IlanlarForm;
